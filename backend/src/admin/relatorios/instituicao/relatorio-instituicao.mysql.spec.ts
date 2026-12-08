import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Role } from '../../../auth/roles.enum';
import {
  semear,
  turmaIntegration,
  type Massa,
} from '../../../../test/fixtures/turma-fixture';
import { Empresa } from '../../../empresa/empresa.entity';
import { Usuario } from '../../../usuario/usuario.entity';
import { Modulo } from '../../../conteudo/modulo/modulo.entity';
import { Aula } from '../../../conteudo/aula/aula.entity';
import { UsuarioAula } from '../../../conteudo/usuario-aula/usuario-aula.entity';
import { Convite } from '../../entities/convite.entity';
import { AdminAuditEvent } from '../../entities/admin-audit-event.entity';
import { AdminAuditService } from '../../admin-audit.service';
import { Turma } from '../../../turma/entities/turma.entity';
import { TurmaProfessor } from '../../../turma/entities/turma-professor.entity';
import { TurmaAluno } from '../../../turma/entities/turma-aluno.entity';
import { TurmaModulo } from '../../../turma/entities/turma-modulo.entity';
import { TurmaAulaAbertura } from '../../../turma/entities/turma-aula-abertura.entity';
import { ConviteTurma } from '../../../turma/entities/convite-turma.entity';
import { CreateTurmas1793577600000 } from '../../../database/migrations/1793577600000-create-turmas';
import { ArcadeNivelAdaptativo1795651200000 } from '../../../database/migrations/1795651200000-arcade-nivel-adaptativo';
import { CreateTurmaTarefa1795046400000 } from '../../../database/migrations/1795046400000-create-turma-tarefa';
import { CreateTurmaDesafio1795132800000 } from '../../../database/migrations/1795132800000-create-turma-desafio';
import { CreateCertificado1795219200000 } from '../../../database/migrations/1795219200000-create-certificado';
import { RelatorioInstituicaoService } from './relatorio-instituicao.service';

/**
 * Banco próprio (`relatorio_instituicao_fixture`) no MySQL descartável, para
 * rodar ao lado dos outros specs sem disputar schema. Opt-in:
 * RUN_TURMA_INTEGRATION=1 e TURMA_MYSQL_PORT; credenciais por
 * RELATORIO_MYSQL_USER/RELATORIO_MYSQL_PASSWORD (padrão: root e a senha da
 * fixture de turmas).
 */
async function relatorioFixture() {
  const port = Number(process.env.TURMA_MYSQL_PORT);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error('Informe TURMA_MYSQL_PORT do container descartável');
  const source = await new DataSource({
    type: 'mysql',
    host: '127.0.0.1',
    port,
    username: process.env.RELATORIO_MYSQL_USER || 'root',
    password: process.env.RELATORIO_MYSQL_PASSWORD || 'turma-fixture-only',
    database: 'relatorio_instituicao_fixture',
    entities: [
      Empresa,
      Usuario,
      Modulo,
      Aula,
      UsuarioAula,
      Convite,
      AdminAuditEvent,
      Turma,
      TurmaProfessor,
      TurmaAluno,
      TurmaModulo,
      TurmaAulaAbertura,
      ConviteTurma,
    ],
    timezone: '-03:00',
    synchronize: true,
    dropSchema: true,
    logging: false,
    poolSize: 10,
  }).initialize();
  const runner = source.createQueryRunner();
  try {
    await new CreateTurmas1793577600000().up(runner);
    await new ArcadeNivelAdaptativo1795651200000().up(runner);
    await new CreateTurmaTarefa1795046400000().up(runner);
    await new CreateTurmaDesafio1795132800000().up(runner);
    await new CreateCertificado1795219200000().up(runner);
  } finally {
    await runner.release();
  }
  // Tabelas fora da fixture, só com as colunas lidas pelo relatório.
  await source.query(`CREATE TABLE activity_completion (
    id varchar(36) PRIMARY KEY, usuario_id int NOT NULL, activity_type varchar(16) NOT NULL,
    activity_id int NOT NULL, result json NOT NULL, xp int NOT NULL DEFAULT 0,
    created_at datetime(6) NOT NULL)`);
  await source.query(`CREATE TABLE arcade_run (
    id int AUTO_INCREMENT PRIMARY KEY, usuario_id int NOT NULL, slug varchar(80) NOT NULL,
    completed tinyint NOT NULL DEFAULT 0, submitted_at datetime(6) NULL, KEY ix_run_usuario (usuario_id))`);
  // BNCC (R8): só as colunas lidas pela seção do relatório.
  await source.query(`CREATE TABLE bncc_habilidade (
    id int AUTO_INCREMENT PRIMARY KEY, codigo varchar(20) NOT NULL UNIQUE,
    descricao varchar(600) NOT NULL, eixo varchar(100) NOT NULL DEFAULT '')`);
  await source.query(`CREATE TABLE aula_bncc (
    aula_versao_id int NOT NULL, habilidade_id int NOT NULL,
    PRIMARY KEY (aula_versao_id, habilidade_id))`);
  return source;
}

// "Agora": 06/12/2026 12:00 em Brasília; 3 meses = outubro a dezembro.
const AGORA = new Date('2026-12-06T12:00:00-03:00');

turmaIntegration('Relatório da instituição — MySQL descartável', () => {
  let source: DataSource;
  let massa: Massa;
  let service: RelatorioInstituicaoService;
  let semTurma: Usuario;
  let turmaId: number;
  let seq = 0;

  const atividade = (
    usuarioId: number,
    tipo: string,
    quando: string,
    xp: number,
    result: Record<string, unknown> = {},
  ) =>
    source.query(
      `INSERT INTO activity_completion (id, usuario_id, activity_type, activity_id, result, xp, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        `00000000-0000-0000-0000-${String(++seq).padStart(12, '0')}`,
        usuarioId,
        tipo,
        seq,
        JSON.stringify(result),
        xp,
        quando,
      ],
    );

  beforeAll(async () => {
    source = await relatorioFixture();
    massa = await semear(source);
    service = new RelatorioInstituicaoService(
      source,
      new AdminAuditService(source),
    );
    const usuarios = source.getRepository(Usuario);
    semTurma = await usuarios.save({
      name: 'Aluno Sem Turma',
      role: Role.USER,
      empresa_id: massa.escolaA.id,
      password: 'x',
      active: true,
    });
    const bloqueado = await usuarios.save({
      name: 'Aluno Bloqueado',
      role: Role.USER,
      empresa_id: massa.escolaA.id,
      password: 'x',
      active: false,
    });
    const { alunoA1: a1, alunoA2: a2, alunoB1: b1 } = massa;
    await source.query(
      `UPDATE usuario SET criado_em = '2026-01-01 08:00:00' WHERE id IN (?)`,
      [[a1.id, a2.id, b1.id, bloqueado.id]],
    );
    await source.query(
      `UPDATE usuario SET criado_em = '2026-11-10 08:00:00' WHERE id = ?`,
      [semTurma.id],
    );

    const turmas = source.getRepository(Turma);
    const turma = await turmas.save({
      empresa_id: massa.escolaA.id,
      nome: '5º A',
      ano_letivo: 2026,
    });
    turmaId = turma.id;
    await turmas.save({
      empresa_id: massa.escolaA.id,
      nome: 'Antiga',
      ano_letivo: 2025,
      ativa: false,
    });
    const turmaB = await turmas.save({
      empresa_id: massa.escolaB.id,
      nome: '5º B',
      ano_letivo: 2026,
    });
    await source.getRepository(TurmaAluno).save([
      { usuario_id: a1.id, turma_id: turma.id, entrou_em: new Date() },
      { usuario_id: a2.id, turma_id: turma.id, entrou_em: new Date() },
      { usuario_id: bloqueado.id, turma_id: turma.id, entrou_em: new Date() },
      { usuario_id: b1.id, turma_id: turmaB.id, entrou_em: new Date() },
    ]);

    // Aulas: 30/11 23:30 em Brasília já é 1º/12 em UTC e deve contar em novembro.
    const aula = (usuarioId: number, aulaId: number, quando: string) =>
      source.query(
        `INSERT INTO usuario_aula (usuario_id, aula_id, completed, completed_at) VALUES (?, ?, 1, ?)`,
        [usuarioId, aulaId, quando],
      );
    await aula(a1.id, massa.aulas[0].id, '2026-11-30 23:30:00');
    await aula(a2.id, massa.aulas[1].id, '2026-12-02 10:00:00');
    await aula(semTurma.id, massa.aulas[2].id, '2026-12-03 09:00:00');
    await aula(b1.id, massa.aulas[0].id, '2026-12-01 09:00:00');
    await aula(bloqueado.id, massa.aulas[0].id, '2026-12-01 09:00:00');

    await atividade(a1.id, 'arcade', '2026-10-15 10:00:00', 30);
    await atividade(a1.id, 'arcade', '2026-09-20 10:00:00', 30); // fora do período
    await atividade(a1.id, 'lesson_quiz', '2026-11-30 23:30:00', 10, {
      score: 80,
    });
    await atividade(a2.id, 'lesson_quiz', '2026-12-02 10:00:00', 5, {
      score: 60,
    });
    await atividade(a2.id, 'module', '2026-12-02 10:00:00', 50);
    await atividade(a1.id, 'checkin', '2026-12-04 08:00:00', 3); // não torna ativo
    await atividade(b1.id, 'arcade', '2026-12-01 10:00:00', 99);

    const certificado = (
      usuarioId: number,
      codigo: string,
      revogado: string | null,
    ) =>
      source.query(
        `INSERT INTO certificado (usuario_id, modulo_id, codigo, nome_aluno, modulo_titulo, concluido_em, emitido_em, revogado_em)
         VALUES (?, ?, ?, 'x', 'Senhas', '2026-12-02 10:00:00', '2026-12-02 10:00:00', ?)`,
        [usuarioId, massa.m1.id, codigo, revogado],
      );
    await certificado(a2.id, 'SP-AAAAA-AAAAA', null);
    await certificado(a1.id, 'SP-BBBBB-BBBBB', '2026-12-03 10:00:00');
    await certificado(b1.id, 'SP-CCCCC-CCCCC', null);

    // Partidas para a tarefa de jogo: a do A2 é anterior ao início e não vale.
    await source.query(
      `INSERT INTO arcade_run (usuario_id, slug, completed, submitted_at) VALUES
       (?, 'termotech', 1, '2026-11-10 10:00:00'), (?, 'termotech', 1, '2026-10-30 10:00:00')`,
      [a1.id, a2.id],
    );
    const tarefa = (
      tipo: 'aula' | 'jogo',
      comeca: string,
      prazo: string,
      status = 'aberta',
    ) =>
      source.query(
        `INSERT INTO turma_tarefa (turma_id, criada_por, tipo, aula_id, game_key, comeca_em, prazo, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          turma.id,
          massa.profA.id,
          tipo,
          tipo === 'aula' ? massa.aulas[0].id : null,
          tipo === 'jogo' ? 'termotech' : null,
          comeca,
          prazo,
          status,
        ],
      );
    await tarefa('aula', '2026-11-20 08:00:00', '2026-11-29 23:59:00');
    await tarefa('jogo', '2026-11-01 08:00:00', '2026-11-25 23:59:00');
    await tarefa('aula', '2026-11-20 08:00:00', '2026-12-20 23:59:00'); // prazo futuro
    await tarefa(
      'aula',
      '2026-11-20 08:00:00',
      '2026-11-28 23:59:00',
      'cancelada',
    );

    const desafio = (semana: string, status: string) =>
      source.query(
        `INSERT INTO turma_desafio (turma_id, criado_por, game_key, meta, semana_inicio, semana_ativa, comeca_em, termina_em, status)
         VALUES (?, ?, 'termotech', 10, ?, ?, ?, ?, ?)`,
        [
          turma.id,
          massa.profA.id,
          semana,
          status === 'cancelado' ? null : semana,
          `${semana} 00:00:00`,
          `${semana} 23:59:59`,
          status,
        ],
      );
    await desafio('2026-11-02', 'concluido');
    await desafio('2026-11-09', 'nao_batido');
    await desafio('2026-11-16', 'cancelado');
    await desafio('2026-09-28', 'concluido'); // antes do período
  }, 60_000);

  afterAll(async () => {
    if (source?.isInitialized) {
      await source.dropDatabase();
      await source.destroy();
    }
  });

  it('evolução por mês no fuso de Brasília, só da escola e só com alunos ativos', async () => {
    const r = await service.relatorio(massa.escolaA.id, 3, AGORA);
    expect(r.empresa).toEqual({ id: massa.escolaA.id, nome: 'Escola A' });
    expect(r.inicio).toBe('2026-10-01');
    expect(r.fim).toBe('2026-12-06');
    const [out, nov, dez] = r.porMes;
    expect(out).toMatchObject({
      mes: '2026-10',
      alunosCadastrados: 2,
      alunosAtivos: 1,
      partidas: 1,
      xp: 30,
      acertoQuiz: null,
    });
    expect(nov).toMatchObject({
      mes: '2026-11',
      alunosCadastrados: 3,
      alunosAtivos: 1,
      aulas: 1,
      acertoQuiz: 80,
      tarefas: { noPrazo: 1, atrasadas: 1, pendentes: 2 },
      desafios: { batidos: 1, naoBatidos: 1 },
    });
    expect(dez).toMatchObject({
      mes: '2026-12',
      alunosCadastrados: 3,
      alunosAtivos: 2,
      engajamento: 67,
      aulas: 2,
      modulos: 1,
      certificados: 1,
      xp: 58,
      xpMedio: 29,
      acertoQuiz: 60,
    });
    expect(r.resumo).toMatchObject({
      alunosCadastrados: 3,
      alunosAtivos: 3,
      engajamento: 100,
      aulas: 3,
      partidas: 1,
      xp: 98,
      xpMedio: 33,
      acertoQuiz: 70,
      quizzes: 2,
    });
    expect(r.alunosSemTurma).toBe(1);
  });

  it('comparação só das turmas ativas da escola, com engajamento', async () => {
    const r = await service.relatorio(massa.escolaA.id, 3, AGORA);
    expect(r.turmas).toHaveLength(1);
    expect(r.turmas[0]).toMatchObject({
      id: turmaId,
      nome: '5º A',
      anoLetivo: 2026,
      alunosCadastrados: 2,
      alunosAtivos: 2,
      engajamento: 100,
      aulas: 2,
      certificados: 1,
      acertoQuiz: 70,
      tarefas: { noPrazo: 1, atrasadas: 1, pendentes: 2 },
      desafios: { batidos: 1, naoBatidos: 1 },
    });
    expect(JSON.stringify(r)).not.toMatch(/Aluno A|Aluno Sem|Bloqueado/);
  });

  it('a outra escola só vê os próprios números', async () => {
    const r = await service.relatorio(massa.escolaB.id, 3, AGORA);
    expect(r.resumo).toMatchObject({
      alunosCadastrados: 1,
      alunosAtivos: 1,
      aulas: 1,
      partidas: 1,
      certificados: 1,
      xp: 99,
    });
    expect(r.turmas.map((t) => t.nome)).toEqual(['5º B']);
  });

  it('escola inexistente: 404', async () => {
    await expect(service.relatorio(999_999, 6, AGORA)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('planilha e auditoria da exportação', async () => {
    const arquivo = await service.planilha(
      massa.escolaA.id,
      massa.adminA.id,
      6,
    );
    expect(arquivo.conteudo.startsWith('﻿')).toBe(true);
    expect(arquivo.conteudo).toContain('5º A;2026;2;');
    const [evento] = await source.query<
      Array<{ acao: string; detalhes: unknown }>
    >(
      `SELECT acao, detalhes FROM admin_audit_event WHERE empresa_id = ? ORDER BY id DESC LIMIT 1`,
      [massa.escolaA.id],
    );
    expect(evento.acao).toBe('relatorio.exportado');
    const detalhes =
      typeof evento.detalhes === 'string'
        ? (JSON.parse(evento.detalhes) as Record<string, unknown>)
        : evento.detalhes;
    expect(detalhes).toMatchObject({
      tipo: 'instituicao',
      dados_pessoais: false,
    });
  });

  it('seção BNCC: por habilidade das aulas da jornada, só números do período', async () => {
    const [aula1, aula2] = massa.aulas;
    await source.getRepository(TurmaModulo).save({
      turma_id: turmaId,
      modulo_id: massa.m1.id,
      posicao: 1,
    });
    await source.query(
      'UPDATE aula SET versao_publicada_id = CASE id WHEN ? THEN 900001 ELSE 900002 END WHERE id IN (?)',
      [aula1.id, [aula1.id, aula2.id]],
    );
    await source.query(
      `INSERT INTO bncc_habilidade (id, codigo, descricao, eixo) VALUES
       (701, 'CG5', '=HYPERLINK("x")', 'Competência geral'), (702, 'EF15LP01', 'Ler', 'Língua Portuguesa')`,
    );
    await source.query(
      'INSERT INTO aula_bncc (aula_versao_id, habilidade_id) VALUES (900001, 701), (900002, 701), (900001, 702)',
    );
    // As notas já semeadas (80 do A1 e 60 do A2) passam a ser destas aulas.
    await source.query(
      `UPDATE activity_completion SET activity_id = CASE usuario_id WHEN ? THEN ? ELSE ? END
        WHERE activity_type = 'lesson_quiz' AND usuario_id IN (?)`,
      [
        massa.alunoA1.id,
        aula1.id,
        aula2.id,
        [massa.alunoA1.id, massa.alunoA2.id],
      ],
    );

    const r = await service.relatorio(massa.escolaA.id, 6, AGORA);
    // 2 alunos ativos na turma (o bloqueado não conta); A1 concluiu a aula 1 e
    // A2 a aula 2. O aluno da outra escola não entra.
    expect(r.bncc).toEqual([
      expect.objectContaining({
        codigo: 'CG5',
        aulas: 2,
        conclusao: 50,
        acertoQuiz: 70,
        quizzes: 2,
      }),
      expect.objectContaining({
        codigo: 'EF15LP01',
        aulas: 1,
        conclusao: 50,
        acertoQuiz: 80,
        quizzes: 1,
      }),
    ]);
    // Janela de janeiro a março de 2027: as conclusões e notas ficam fora.
    const depois = await service.relatorio(
      massa.escolaA.id,
      3,
      new Date('2027-03-06T12:00:00-03:00'),
    );
    expect(depois.bncc.find((l) => l.codigo === 'EF15LP01')).toMatchObject({
      aulas: 1,
      conclusao: 0,
      acertoQuiz: null,
    });
    // A outra escola não tem a turma na jornada: seção vazia.
    expect((await service.relatorio(massa.escolaB.id, 6, AGORA)).bncc).toEqual(
      [],
    );

    const arquivo = await service.planilha(
      massa.escolaA.id,
      massa.adminA.id,
      6,
    );
    expect(arquivo.conteudo).toContain('BNCC: habilidades');
    expect(arquivo.conteudo).toContain(`CG5;"'=HYPERLINK(""x"")"`);
    expect(arquivo.conteudo).not.toContain(massa.alunoA1.name);
  });
});
