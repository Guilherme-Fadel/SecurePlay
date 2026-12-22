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
import { RelatorioEmail1795478400000 } from '../database/migrations/1795478400000-relatorio-email';
import { RelatorioInstituicaoService } from '../admin/relatorios/instituicao/relatorio-instituicao.service';
import type { ComposedEmail } from '../registration/email.service';
import { RelatorioEmailPreferencia } from './relatorio-email-preferencia.entity';
import { RelatoriosEmailPreferenciasService } from './relatorios-email-preferencias.service';
import { RelatoriosEmailService } from './relatorios-email.service';
import {
  contarPendentes,
  destinatariosPendentes,
  resumoSemanalDaTurma,
} from './relatorios-email-dados';
import { tokenDescadastro } from './relatorios-email-regras';

/**
 * Banco próprio (`relatorios_email_fixture`) e usuário próprio no MySQL
 * descartável. Opt-in: RUN_TURMA_INTEGRATION=1 e TURMA_MYSQL_PORT; credenciais
 * por RELATORIOS_MYSQL_USER/RELATORIOS_MYSQL_PASSWORD (padrão: root e a senha da
 * fixture de turmas). Confere o SQL de verdade: migração, seleção de pendentes,
 * marca condicional do período, números da semana e o mês fechado do R5.
 */
async function fixture() {
  const port = Number(process.env.TURMA_MYSQL_PORT);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error('Informe TURMA_MYSQL_PORT do container descartável');
  const source = await new DataSource({
    type: 'mysql',
    host: '127.0.0.1',
    port,
    username: process.env.RELATORIOS_MYSQL_USER || 'root',
    password: process.env.RELATORIOS_MYSQL_PASSWORD || 'turma-fixture-only',
    database: 'relatorios_email_fixture',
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
      RelatorioEmailPreferencia,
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
    await new RelatorioEmail1795478400000().up(runner);
    await runner.query(
      `CREATE TABLE activity_completion (
        id varchar(36) PRIMARY KEY, usuario_id int NOT NULL,
        activity_type varchar(16) NOT NULL, activity_id int NOT NULL,
        xp int NOT NULL DEFAULT 0,
        result json NULL,
        created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6))`,
    );
  } finally {
    await runner.release();
  }
  return source;
}

const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;

turmaIntegration(
  'Relatórios por e-mail — integração em MySQL descartável',
  () => {
    let source: DataSource;
    let massa: Massa;
    let turma: Turma;
    let preferencias: RelatoriosEmailPreferenciasService;
    let job: RelatoriosEmailService;
    const enviados: Array<{
      para: string;
      email: ComposedEmail;
      chave: string;
    }> = [];
    const email = {
      sendComposed: jest.fn(
        (para: string, mensagem: ComposedEmail, chave: string) => {
          enviados.push({ para, email: mensagem, chave });
          return Promise.resolve();
        },
      ),
      orcamentoDisponivel: jest.fn().mockResolvedValue(true),
      siteUrl: (caminho: string, fragmento?: string) =>
        `https://secureplaybr.com${caminho}${fragmento ? `#${fragmento}` : ''}`,
    };
    const redis = {
      acquireLease: jest.fn().mockResolvedValue(true),
      releaseLease: jest.fn().mockResolvedValue(undefined),
      incrBy: jest.fn().mockResolvedValue(1),
    };
    // Semana passada (Brasília) e a segunda 10:00 desta semana.
    const semana = somarDias(segundaDaSemana(new Date()), -7);
    const naSemana = (dias: number, horas = 10) =>
      new Date(meiaNoiteSP(somarDias(semana, dias)).getTime() + horas * HORA);
    const segundaDez = naSemana(7, 10);

    beforeAll(async () => {
      process.env.JWT_SECRET = 'segredo-de-teste';
      source = await fixture();
      massa = await semear(source);
      await source
        .getRepository(Usuario)
        .update(massa.alunoA1.id, { name: 'Ana Souza Lima' });
      await source
        .getRepository(Usuario)
        .update(massa.alunoA2.id, { name: 'Bruno Costa' });
      preferencias = new RelatoriosEmailPreferenciasService(
        source,
        email as never,
      );
      job = new RelatoriosEmailService(
        source,
        email as never,
        preferencias,
        new RelatorioInstituicaoService(source, new AdminAuditService(source)),
        redis as never,
      );
      turma = await source
        .getRepository(Turma)
        .save({ empresa_id: massa.escolaA.id, nome: '5º A', ano_letivo: 2026 });
      const faz30dias = new Date(segundaDez.getTime() - 30 * DIA);
      await source.getRepository(TurmaAluno).save([
        {
          usuario_id: massa.alunoA1.id,
          turma_id: turma.id,
          entrou_em: faz30dias,
        },
        {
          usuario_id: massa.alunoA2.id,
          turma_id: turma.id,
          entrou_em: faz30dias,
        },
      ]);
      await source
        .getRepository(TurmaProfessor)
        .save({ turma_id: turma.id, usuario_id: massa.profA.id });
    }, 60_000);

    afterAll(async () => {
      await source?.destroy();
    });

    it('migração desce e sobe de novo (idempotente) sem tocar outras tabelas', async () => {
      const runner = source.createQueryRunner();
      try {
        const migracao = new RelatorioEmail1795478400000();
        await migracao.down(runner);
        expect(await runner.hasTable('relatorio_email_preferencia')).toBe(
          false,
        );
        expect(await runner.hasTable('usuario')).toBe(true);
        await migracao.up(runner);
        await migracao.up(runner);
        expect(await runner.hasTable('relatorio_email_preferencia')).toBe(true);
      } finally {
        await runner.release();
      }
    });

    it('pendentes: professor com turma ativa e admin; sem turma, desligado ou já marcado fica de fora', async () => {
      const professores = await destinatariosPendentes(
        source,
        'semanal_professor',
        semana,
        segundaDez,
        0,
        50,
      );
      expect(professores.map((p) => p.id)).toEqual([massa.profA.id]);
      expect(professores[0]).toMatchObject({
        empresa_id: massa.escolaA.id,
        escola: 'Escola A',
      });
      const admins = await destinatariosPendentes(
        source,
        'mensal_escola',
        '2026-11',
        segundaDez,
        0,
        50,
      );
      expect(admins.map((p) => p.id)).toEqual([massa.adminA.id]);

      const linha = await preferencias.garantir(
        massa.profA.id,
        'semanal_professor',
      );
      // Corrida: a segunda criação é ignorada pela chave primária.
      await preferencias.garantir(massa.profA.id, 'semanal_professor');
      expect(await preferencias.reivindicar(linha, semana, segundaDez)).toBe(
        true,
      );
      expect(await preferencias.reivindicar(linha, semana, segundaDez)).toBe(
        false,
      );
      expect(
        await contarPendentes(source, 'semanal_professor', semana, segundaDez),
      ).toBe(0);
      // Semana seguinte volta a ser pendente; desfazer devolve a anterior.
      expect(
        await contarPendentes(
          source,
          'semanal_professor',
          somarDias(semana, 7),
          segundaDez,
        ),
      ).toBe(1);
      await preferencias.desfazer(linha, semana);
      expect(
        await contarPendentes(source, 'semanal_professor', semana, segundaDez),
      ).toBe(1);

      await preferencias.definir(massa.profA.id, false);
      expect(
        await contarPendentes(source, 'semanal_professor', semana, segundaDez),
      ).toBe(0);
      await preferencias.definir(massa.profA.id, true);
      expect(
        await contarPendentes(source, 'semanal_professor', semana, segundaDez),
      ).toBe(1);
    });

    it('números da semana da turma, tarefas, desafio e aviso só com primeiro nome', async () => {
      const aluno = massa.alunoA1.id;
      const [aula1, aula2] = massa.aulas;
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
      await source.getRepository(ArcadeRun).save({
        run_id: '00000000-0000-4000-8000-000000000001',
        usuario_id: aluno,
        slug: 'quiz-relampago',
        game_type: ArcadeGameType.QUIZ,
        xp_base: 10,
        expires_at: naSemana(2),
        submitted_at: naSemana(2),
        completed: true,
      });
      await source.query(
        `INSERT INTO activity_completion (id, usuario_id, activity_type, activity_id, xp, created_at)
       VALUES ('a1', ?, 'arcade', 1, 10, ?), ('a2', ?, 'checkin', 1, 5, ?)`,
        [aluno, naSemana(2), massa.alunoA2.id, naSemana(2)],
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
          aula_id: aula2.id,
          comeca_em: naSemana(0, 1),
          prazo: naSemana(10),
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
        status: 'nao_batido',
      });
      await source.getRepository(Certificado).save({
        usuario_id: aluno,
        modulo_id: massa.m1.id,
        codigo: 'SP-ABCDE-23457',
        nome_aluno: 'Ana Souza Lima',
        modulo_titulo: 'Senhas',
        concluido_em: naSemana(4),
        emitido_em: naSemana(4),
      });

      const resumo = await resumoSemanalDaTurma(
        source.manager,
        { id: turma.id, nome: turma.nome },
        massa.escolaA.id,
        semana,
        segundaDez,
      );
      expect(resumo).toMatchObject({
        cadastrados: 2,
        ativos: 1,
        aulas: 1,
        partidas: 1,
        certificados: 1,
        tarefasVencidas: { tarefas: 1, noPrazo: 1, atrasadas: 0, pendentes: 1 },
        tarefasDaSemana: 1,
        desafio: { jogo: 'Quiz Relâmpago', batido: false },
        // Check-in não conta como atividade: Bruno está parado há 14+ dias.
        semAtividade: ['Bruno'],
        semAtividadeTotal: 1,
      });
    });

    it('job manda uma vez por pessoa e período, sem nome completo de aluno', async () => {
      enviados.length = 0;
      const balancos = await job.rodada(segundaDez);
      const semanal = balancos.find((b) => b.tipo === 'semanal_professor')!;
      expect(semanal).toMatchObject({ periodo: semana, enviados: 1 });
      const doProfessor = enviados.find(
        (e) =>
          e.chave === `relatorio-semanal_professor-${massa.profA.id}-${semana}`,
      )!;
      expect(doProfessor.para).toBe(massa.profA.email);
      expect(doProfessor.email.text).toContain('Bruno');
      expect(doProfessor.email.text).not.toMatch(/Bruno Costa|Ana Souza/);
      const mensal = enviados.filter((e) => e.chave.includes('mensal_escola'));
      expect(mensal).toHaveLength(1);
      expect(mensal[0].email.text).not.toMatch(/Ana|Bruno/);

      const antes = enviados.length;
      await job.rodada(new Date(segundaDez.getTime() + HORA));
      expect(enviados).toHaveLength(antes);

      const linha = await source
        .getRepository(RelatorioEmailPreferencia)
        .findOneByOrFail({
          usuario_id: massa.profA.id,
          tipo: 'semanal_professor',
        });
      expect(linha.ultimo_periodo).toBe(semana);
      // Descadastro pelo token do e-mail desliga a linha.
      await preferencias.descadastrar(
        tokenDescadastro(linha.descadastro_chave),
      );
      expect((await preferencias.daConta(massa.profA.id)).ativo).toBe(false);
    });

    it('mês fechado do R5 roda no MySQL e não inclui o mês seguinte', async () => {
      const mes = semana.slice(0, 7);
      const r = await new RelatorioInstituicaoService(
        source,
        new AdminAuditService(source),
      ).relatorioDoMes(massa.escolaA.id, mes);
      expect(r.porMes.map((m) => m.mes)).toEqual([mes]);
      expect(r.turmas.map((t) => t.nome)).toEqual(['5º A']);
    });
  },
);
