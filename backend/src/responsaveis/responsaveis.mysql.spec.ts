import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  Massa,
  semear,
  turmaIntegration,
} from '../../test/fixtures/turma-fixture';
import { Empresa } from '../empresa/empresa.entity';
import { Usuario } from '../usuario/usuario.entity';
import { Modulo } from '../conteudo/modulo/modulo.entity';
import { Aula } from '../conteudo/aula/aula.entity';
import { UsuarioAula } from '../conteudo/usuario-aula/usuario-aula.entity';
import { Convite } from '../admin/entities/convite.entity';
import { AdminAuditEvent } from '../admin/entities/admin-audit-event.entity';
import { AdminAuditService } from '../admin/admin-audit.service';
import {
  ArcadeGame,
  ArcadeGameType,
} from '../arcade/entities/arcade-game.entity';
import { ArcadeRun } from '../arcade/entities/arcade-run.entity';
import { Turma } from '../turma/entities/turma.entity';
import { TurmaProfessor } from '../turma/entities/turma-professor.entity';
import { TurmaAluno } from '../turma/entities/turma-aluno.entity';
import { TurmaModulo } from '../turma/entities/turma-modulo.entity';
import { TurmaAulaAbertura } from '../turma/entities/turma-aula-abertura.entity';
import { ConviteTurma } from '../turma/entities/convite-turma.entity';
import { TurmaTarefa } from '../turma/tarefas/turma-tarefa.entity';
import { TurmaDesafio } from '../turma/desafios/turma-desafio.entity';
import { TurmaAcessoService } from '../turma/turma-acesso.service';
import {
  meiaNoiteSP,
  segundaDaSemana,
  somarDias,
} from '../turma/desafios/desafios-regras';
import { Certificado } from '../certificado/certificado.entity';
import { CreateTurmas1793577600000 } from '../database/migrations/1793577600000-create-turmas';
import { ArcadeNivelAdaptativo1795651200000 } from '../database/migrations/1795651200000-arcade-nivel-adaptativo';
import { CreateTurmaTarefa1795046400000 } from '../database/migrations/1795046400000-create-turma-tarefa';
import { CreateTurmaDesafio1795132800000 } from '../database/migrations/1795132800000-create-turma-desafio';
import { CreateCertificado1795219200000 } from '../database/migrations/1795219200000-create-certificado';
import { CreateResponsaveis1795305600000 } from '../database/migrations/1795305600000-create-responsaveis';
import { ResponsavelAluno } from './responsavel-aluno.entity';
import { ResponsavelRelatorioLink } from './responsavel-relatorio-link.entity';
import { ResponsaveisService } from './responsaveis.service';
import { ResponsaveisPublicoService } from './responsaveis-publico.service';
import { ResponsaveisEnvioService } from './responsaveis-envio.service';
import { ResponsaveisResumoService } from './responsaveis-resumo.service';
import type { ComposedEmail } from '../registration/email.service';

/**
 * Banco próprio (`responsaveis_fixture`) e usuário próprio no MySQL descartável.
 * Opt-in: RUN_TURMA_INTEGRATION=1 e TURMA_MYSQL_PORT; credenciais por
 * RESPONSAVEIS_MYSQL_USER/RESPONSAVEIS_MYSQL_PASSWORD (padrão: root e a senha
 * da fixture de turmas). Confere o SQL de verdade: migração, travas
 * (pessimistic_write), índice único, marca idempotente da semana e as contagens
 * do resumo e do relatório.
 */
async function responsaveisFixture() {
  const port = Number(process.env.TURMA_MYSQL_PORT);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error('Informe TURMA_MYSQL_PORT do container descartável');
  const source = await new DataSource({
    type: 'mysql',
    host: '127.0.0.1',
    port,
    username: process.env.RESPONSAVEIS_MYSQL_USER || 'root',
    password: process.env.RESPONSAVEIS_MYSQL_PASSWORD || 'turma-fixture-only',
    database: 'responsaveis_fixture',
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
      ArcadeGame,
      ArcadeRun,
      TurmaTarefa,
      TurmaDesafio,
      Certificado,
      ResponsavelAluno,
      ResponsavelRelatorioLink,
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
    await new CreateResponsaveis1795305600000().up(runner);
    // Só as colunas que o resumo lê (a migração real exige o legado de missões).
    await runner.query(
      `CREATE TABLE activity_completion (
        id varchar(36) PRIMARY KEY, usuario_id int NOT NULL,
        activity_type varchar(16) NOT NULL, activity_id int NOT NULL,
        xp int NOT NULL DEFAULT 0,
        created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6))`,
    );
  } finally {
    await runner.release();
  }
  return source;
}

const HORA = 60 * 60 * 1000;

turmaIntegration('Responsáveis — integração em MySQL descartável', () => {
  let source: DataSource;
  let massa: Massa;
  let turma: Turma;
  let gestao: ResponsaveisService;
  let publico: ResponsaveisPublicoService;
  let resumo: ResponsaveisResumoService;
  const enviados: Array<{ para: string; email: ComposedEmail }> = [];
  const email = {
    sendComposed: jest.fn((para: string, mensagem: ComposedEmail) => {
      enviados.push({ para, email: mensagem });
      return Promise.resolve();
    }),
    siteUrl: (caminho: string, fragmento?: string) =>
      `https://secureplaybr.com${caminho}${fragmento ? `#${fragmento}` : ''}`,
  };
  const contadores = new Map<string, number>();
  const redis = {
    incrBy: (chave: string, n: number) => {
      contadores.set(chave, (contadores.get(chave) ?? 0) + n);
      return Promise.resolve(contadores.get(chave)!);
    },
  };
  // Semana passada (segunda a domingo, Brasília) e a segunda 10:00 desta semana.
  const semana = somarDias(segundaDaSemana(new Date()), -7);
  const naSemana = (dias: number, horas = 10) =>
    new Date(meiaNoiteSP(somarDias(semana, dias)).getTime() + horas * HORA);
  const segundaDez = naSemana(7, 10);

  beforeAll(async () => {
    process.env.JWT_SECRET = 'segredo-de-teste';
    process.env.EMAIL_RESPONSAVEIS_DAILY_LIMIT = '80';
    source = await responsaveisFixture();
    massa = await semear(source);
    const acesso = new TurmaAcessoService(source);
    const envio = new ResponsaveisEnvioService(
      source,
      email as never,
      redis as never,
    );
    gestao = new ResponsaveisService(
      source,
      acesso,
      new AdminAuditService(source),
      envio,
    );
    publico = new ResponsaveisPublicoService(source);
    resumo = new ResponsaveisResumoService(source, email as never, envio);
    turma = await source
      .getRepository(Turma)
      .save({ empresa_id: massa.escolaA.id, nome: '5º A', ano_letivo: 2026 });
    await source.getRepository(TurmaAluno).save([
      {
        usuario_id: massa.alunoA1.id,
        turma_id: turma.id,
        entrou_em: new Date(),
      },
      {
        usuario_id: massa.alunoA2.id,
        turma_id: turma.id,
        entrou_em: new Date(),
      },
    ]);
    await source
      .getRepository(TurmaProfessor)
      .save({ turma_id: turma.id, usuario_id: massa.profA.id });
    await source.getRepository(TurmaModulo).save([
      { turma_id: turma.id, modulo_id: massa.m1.id, posicao: 1 },
      { turma_id: turma.id, modulo_id: massa.m2.id, posicao: 2 },
    ]);
  }, 60_000);

  afterAll(async () => {
    await source?.destroy();
  });

  it('migração desce e sobe de novo (idempotente) sem tocar outras tabelas', async () => {
    const runner = source.createQueryRunner();
    try {
      const migracao = new CreateResponsaveis1795305600000();
      await migracao.down(runner);
      expect(await runner.hasTable('responsavel_aluno')).toBe(false);
      expect(await runner.hasTable('responsavel_relatorio_link')).toBe(false);
      expect(await runner.hasTable('usuario')).toBe(true);
      await migracao.up(runner);
      await migracao.up(runner);
      expect(await runner.hasTable('responsavel_aluno')).toBe(true);
      expect(await runner.hasTable('responsavel_relatorio_link')).toBe(true);
    } finally {
      await runner.release();
    }
  });

  it('cadastro com trava, índice único e escopo: professor de outra escola recebe 404', async () => {
    const { responsavel } = await gestao.adicionar(
      massa.profA.id,
      turma.id,
      massa.alunoA1.id,
      'Mae.A1@Exemplo.com',
    );
    expect(responsavel.email_mascarado).toBe('m***@exemplo.com');
    await expect(
      gestao.adicionar(
        massa.adminA.id,
        turma.id,
        massa.alunoA1.id,
        'mae.a1@exemplo.com',
      ),
    ).rejects.toThrow('já está cadastrado');
    await expect(
      gestao.listar(massa.profB.id, turma.id, massa.alunoA1.id),
    ).rejects.toBeInstanceOf(NotFoundException);
    const banco = await source
      .getRepository(ResponsavelAluno)
      .findOneByOrFail({ id: responsavel.id });
    expect(banco.email).toBe('mae.a1@exemplo.com');
    expect(banco.confirmacao_token_hash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('confirma pelo token do e-mail (uso único) e o resumo semanal sai uma vez com os números da semana', async () => {
    const confirmacao = enviados.find((e) => e.para === 'mae.a1@exemplo.com')!;
    const token = confirmacao.email.content.action.url.split('#')[1];
    await expect(publico.confirmar(token)).resolves.toMatchObject({
      primeiro_nome: 'Aluno',
    });
    await expect(publico.confirmar(token)).rejects.toBeInstanceOf(
      NotFoundException,
    );

    const aluno = massa.alunoA1.id;
    const [aula1, aula2, aula3] = massa.aulas;
    await source.getRepository(UsuarioAula).save([
      {
        usuario_id: aluno,
        aula_id: aula1.id,
        completed: true,
        completed_at: naSemana(1),
        progress_percent: 100,
      },
      {
        usuario_id: aluno,
        aula_id: aula2.id,
        completed: true,
        completed_at: naSemana(-3),
        progress_percent: 100,
      },
      {
        usuario_id: massa.alunoA2.id,
        aula_id: aula3.id,
        completed: true,
        completed_at: naSemana(2),
        progress_percent: 100,
      },
    ]);
    await source.getRepository(ArcadeGame).save({
      slug: 'quiz-relampago',
      title: 'Quiz Relâmpago',
      game_type: ArcadeGameType.QUIZ,
      description: 'Quiz',
      tag: 'Jogo',
      xp_base: 10,
      color: '#000000',
      color_dark: '#000000',
    });
    const partida = (n: number, quando: Date, usuario = aluno) =>
      source.getRepository(ArcadeRun).save({
        run_id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
        usuario_id: usuario,
        slug: 'quiz-relampago',
        game_type: ArcadeGameType.QUIZ,
        xp_base: 10,
        expires_at: quando,
        submitted_at: quando,
        completed: true,
      });
    await partida(1, naSemana(2));
    await partida(2, naSemana(3));
    await partida(3, naSemana(3), massa.alunoA2.id);
    await source.query(
      `INSERT INTO activity_completion (id, usuario_id, activity_type, activity_id, xp, created_at)
       VALUES ('a1', ?, 'lesson', 1, 40, ?), ('a2', ?, 'arcade', 2, 15, ?), ('a3', ?, 'arcade', 3, 99, ?)`,
      [aluno, naSemana(1), aluno, naSemana(2), massa.alunoA2.id, naSemana(2)],
    );
    await source.getRepository(TurmaTarefa).save([
      {
        turma_id: turma.id,
        criada_por: massa.profA.id,
        tipo: 'aula',
        aula_id: aula1.id,
        comeca_em: naSemana(0, 1),
        prazo: naSemana(3),
      },
      {
        turma_id: turma.id,
        criada_por: massa.profA.id,
        tipo: 'aula',
        aula_id: aula3.id,
        comeca_em: naSemana(0, 1),
        prazo: naSemana(4),
      },
    ]);
    await source.getRepository(TurmaDesafio).save({
      turma_id: turma.id,
      criado_por: massa.profA.id,
      game_key: 'quiz-relampago',
      meta: 2,
      semana_inicio: semana,
      semana_ativa: semana,
      comeca_em: naSemana(0, 0),
      termina_em: naSemana(7, 0),
      status: 'concluido',
      concluido_em: naSemana(3),
    });
    await source.getRepository(Certificado).save({
      usuario_id: aluno,
      modulo_id: massa.m1.id,
      codigo: 'SP-ABCDE-23456',
      nome_aluno: 'Aluno A1',
      modulo_titulo: 'Senhas',
      concluido_em: naSemana(4),
      emitido_em: naSemana(4),
    });

    enviados.length = 0;
    const balanco = await resumo.enviarResumos(segundaDez);
    expect(balanco).toMatchObject({ semana, enviados: 1, falhas: 0 });
    const [{ para, email: mensagem }] = enviados;
    expect(para).toBe('mae.a1@exemplo.com');
    const numeros = Object.fromEntries(
      mensagem.content.details!.items.map((i) => [i.label, i.value]),
    );
    expect(numeros).toEqual({
      'Aulas concluídas': '1',
      'Partidas de jogos': '2',
      'XP ganho': '55',
      'Tarefas feitas': '1',
      'Tarefas atrasadas': '1',
      'Certificados novos': '1',
    });
    expect(mensagem.text).toContain(
      'medalha do desafio da semana no jogo Quiz Relâmpago',
    );
    expect(mensagem.text).not.toContain('Aluno A1');

    // Idempotente por semana: outra rodada (ou outra instância) não repete.
    await expect(resumo.enviarResumos(segundaDez)).resolves.toMatchObject({
      enviados: 0,
    });
    expect(enviados).toHaveLength(1);

    // O link do e-mail abre o relatório só com dados do aluno.
    const caminho = new URL(mensagem.content.action.url).pathname;
    const relatorio = await publico.relatorio(caminho.split('/').pop()!);
    expect(relatorio.aluno).toEqual({
      primeiro_nome: 'Aluno',
      escola: 'Escola A',
      turma: '5º A',
    });
    expect(
      relatorio.modulos.map((m) => [m.titulo, m.concluidas, m.total]),
    ).toEqual([
      ['Senhas', 2, 2],
      ['Golpes', 0, 1],
    ]);
    expect(relatorio.jogos.jogos).toEqual([
      { titulo: 'Quiz Relâmpago', partidas: 2 },
    ]);
    expect(relatorio.tarefas.map((t) => t.situacao).sort()).toEqual([
      'atrasada',
      'feita',
    ]);
    expect(relatorio.certificados).toEqual([
      expect.objectContaining({ modulo: 'Senhas', codigo: 'SP-ABCDE-23456' }),
    ]);
    const texto = JSON.stringify(relatorio);
    expect(texto).not.toMatch(/exemplo\.com|Aluno A2|Aluno A1/);
  });

  it('descadastro em um clique para os resumos e derruba o link do relatório', async () => {
    const [{ email: mensagem }] = enviados;
    const descadastro = mensagem.content.unsubscribe!.url.split('#')[1];
    const relatorio = new URL(mensagem.content.action.url).pathname
      .split('/')
      .pop()!;
    await expect(publico.descadastrar(descadastro)).resolves.toEqual({
      sucesso: true,
    });
    await expect(publico.relatorio(relatorio)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(await source.getRepository(ResponsavelRelatorioLink).count()).toBe(
      0,
    );
  });

  it('excluir a conta do aluno leva os responsáveis junto (FK em cascata)', async () => {
    await gestao.adicionar(
      massa.adminA.id,
      turma.id,
      massa.alunoA2.id,
      'pai.a2@exemplo.com',
    );
    await source.query('DELETE FROM turma_aluno WHERE usuario_id = ?', [
      massa.alunoA2.id,
    ]);
    await source.query('DELETE FROM usuario_aula WHERE usuario_id = ?', [
      massa.alunoA2.id,
    ]);
    await source.query('DELETE FROM arcade_run WHERE usuario_id = ?', [
      massa.alunoA2.id,
    ]);
    await source.query('DELETE FROM admin_audit_event WHERE alvo_id = ?', [
      massa.alunoA2.id,
    ]);
    await source.query('DELETE FROM usuario WHERE id = ?', [massa.alunoA2.id]);
    expect(
      await source
        .getRepository(ResponsavelAluno)
        .countBy({ aluno_id: massa.alunoA2.id }),
    ).toBe(0);
  });
});
