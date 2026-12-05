import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  Massa,
  falha,
  semear,
  turmaFixture,
  turmaIntegration,
} from '../../../test/fixtures/turma-fixture';
import { Role } from '../../auth/roles.enum';
import { AdminAuditService } from '../../admin/admin-audit.service';
import { AdminAuditEvent } from '../../admin/entities/admin-audit-event.entity';
import {
  ArcadeGame,
  ArcadeGameType,
} from '../../arcade/entities/arcade-game.entity';
import { ArcadeRun } from '../../arcade/entities/arcade-run.entity';
import { Empresa } from '../../empresa/empresa.entity';
import { NotificationService } from '../../notification/notification.service';
import { Usuario } from '../../usuario/usuario.entity';
import { CreateTurmaDesafio1795132800000 } from '../../database/migrations/1795132800000-create-turma-desafio';
import { Turma } from '../entities/turma.entity';
import { TurmaAcessoService } from '../turma-acesso.service';
import { TurmaService } from '../turma.service';
import { TurmaDesafio } from './turma-desafio.entity';
import { DesafiosService, JA_TEM_DESAFIO } from './desafios.service';
import { DesafiosAvaliacaoService } from './desafios-avaliacao.service';
import { MeuDesafioService } from './meu-desafio.service';
import { limitesDaSemana, segundaDaSemana, somarDias } from './desafios-regras';

const DIA = 24 * 60 * 60 * 1000;

type Aviso = { usuarioId: number; groupKey: string; title: string };

turmaIntegration('Desafio da semana em MySQL descartável', () => {
  let source: DataSource;
  let massa: Massa;
  let turmas: TurmaService;
  let desafios: DesafiosService;
  let avaliacao: DesafiosAvaliacaoService;
  let meu: MeuDesafioService;
  let profA2: Usuario;
  let runSeq = 0;
  const notify = jest.fn((itens: unknown[]) => Promise.resolve(itens.length));
  const semanaAtual = () => segundaDaSemana(new Date());
  const avisos = (prefixo: string) =>
    notify.mock.calls
      .flatMap((call) => call[0] as Aviso[])
      .filter((n) => n.groupKey.startsWith(prefixo));

  beforeAll(async () => {
    ({ source } = await turmaFixture({
      entidades: [TurmaDesafio, ArcadeGame, ArcadeRun],
      migracoes: [new CreateTurmaDesafio1795132800000()],
    }));
    massa = await semear(source);
    const audit = new AdminAuditService(source);
    const acesso = new TurmaAcessoService(source);
    turmas = new TurmaService(source, audit);
    avaliacao = new DesafiosAvaliacaoService(source, {
      notify,
    } as unknown as NotificationService);
    desafios = new DesafiosService(source, acesso, audit, avaliacao);
    meu = new MeuDesafioService(source, acesso, avaliacao);
    profA2 = await source.getRepository(Usuario).save({
      name: 'Prof A2',
      role: Role.TEACHER,
      empresa_id: massa.escolaA.id,
      password: 'hash-fixture',
      email: `profa2${Date.now()}@fixture.test`,
      active: true,
    });
    const jogo = (slug: string, title: string, tipo: ArcadeGameType) =>
      source.getRepository(ArcadeGame).save({
        slug,
        title,
        game_type: tipo,
        description: title,
        tag: 'Jogo',
        xp_base: 10,
        color: '#000000',
        color_dark: '#000000',
      });
    await jogo('quiz-relampago', 'Quiz Relâmpago', ArcadeGameType.QUIZ);
    await jogo('caca-phishing', 'Caça ao Phishing', ArcadeGameType.PHISHING);
    await jogo('termotech', 'Termotech', ArcadeGameType.CLIENT_ONLY);
    await source.getRepository(Empresa).update(massa.escolaA.id, {
      parametros_funcionalidades: {
        rankingEnabled: true,
        globalRankingEnabled: false,
        achievementsEnabled: false,
        enabledGames: ['quiz-relampago', 'termotech'],
      },
    });
  }, 60_000);

  afterAll(async () => {
    await source?.destroy();
  });

  beforeEach(async () => {
    notify.mockClear();
    await source.createQueryBuilder().delete().from(ArcadeRun).execute();
  });

  /** Turma com profA e os dois alunos da escola A (aluno fica em uma turma por vez). */
  async function turmaPronta(nome: string) {
    const turma = await turmas.criar(massa.adminA.id, massa.escolaA.id, {
      nome,
      ano_letivo: 2026,
    });
    await turmas.vincularProfessor(
      massa.adminA.id,
      massa.escolaA.id,
      turma.id,
      massa.profA.id,
    );
    await turmas.adicionarAlunos(massa.adminA.id, massa.escolaA.id, turma.id, [
      massa.alunoA1.id,
      massa.alunoA2.id,
    ]);
    return turma;
  }

  async function partidas(
    usuarioId: number,
    quantas: number,
    {
      slug = 'quiz-relampago',
      quando = new Date(),
      completed = true,
    }: { slug?: string; quando?: Date; completed?: boolean } = {},
  ) {
    for (let i = 0; i < quantas; i++)
      await source.getRepository(ArcadeRun).save({
        run_id: `00000000-0000-4000-8000-${String(++runSeq).padStart(12, '0')}`,
        usuario_id: usuarioId,
        slug,
        game_type: ArcadeGameType.QUIZ,
        xp_base: 10,
        expires_at: quando,
        submitted_at: quando,
        completed,
      });
  }

  const novo = (
    meta: number,
    semana = semanaAtual(),
    game_key = 'quiz-relampago',
  ) => ({ game_key, meta, semana_inicio: semana });

  it('cria o desafio da semana, avisa os alunos e não aceita outro na mesma semana', async () => {
    const turma = await turmaPronta('Criação');
    // Partida antes do desafio existir não conta.
    await partidas(massa.alunoA1.id, 2, {
      quando: new Date(Date.now() - 5000),
    });
    const desafio = await desafios.criar(massa.profA.id, turma.id, novo(10));
    expect(desafio).toMatchObject({
      game_key: 'quiz-relampago',
      jogo_nome: 'Quiz Relâmpago',
      meta: 10,
      semana_inicio: semanaAtual(),
      status: 'em_andamento',
      situacao: 'em_andamento',
      progresso: { total: 0, meta: 10, alunos_ativos: 2 },
      pode_editar: false,
      pode_cancelar: true,
    });
    expect(desafio.termina_em).toBe(
      limitesDaSemana(semanaAtual()).fim.toISOString(),
    );
    const inicio = avisos(`desafio-inicio:${desafio.id}`);
    expect(inicio.map((n) => n.usuarioId).sort()).toEqual(
      [massa.alunoA1.id, massa.alunoA2.id].sort(),
    );
    // O agendador não repete o aviso.
    notify.mockClear();
    await avaliacao.avisarInicio();
    expect(avisos(`desafio-inicio:${desafio.id}`)).toEqual([]);

    await falha(
      desafios.criar(massa.profA.id, turma.id, novo(20)),
      ConflictException,
      JA_TEM_DESAFIO,
    );
    const opcoes = await desafios.opcoes(massa.profA.id, turma.id);
    expect(opcoes.semanas).toHaveLength(5);
    expect(opcoes.semanas[0]).toMatchObject({ atual: true, ocupada: true });
    expect(opcoes.semanas[1]).toMatchObject({ atual: false, ocupada: false });
    expect(opcoes).toMatchObject({
      alunos_ativos: 2,
      meta_sugerida: 5,
      teto_por_aluno: 5,
    });
    // Só jogos ativos, liberados e que registram partida no servidor.
    expect(opcoes.jogos.map((j) => j.game_key)).toEqual(['quiz-relampago']);
    const auditoria = await source.getRepository(AdminAuditEvent).findOne({
      where: { acao: 'turma.desafio_criado', alvo_id: turma.id },
    });
    expect(auditoria).toBeTruthy();
  });

  it('recusa jogo não liberado, semana fora da janela e turma arquivada', async () => {
    const turma = await turmaPronta('Validação');
    await falha(
      desafios.criar(
        massa.profA.id,
        turma.id,
        novo(10, semanaAtual(), 'caca-phishing'),
      ),
      BadRequestException,
      'Escolha um jogo liberado para a escola',
    );
    await falha(
      desafios.criar(
        massa.profA.id,
        turma.id,
        novo(10, semanaAtual(), 'termotech'),
      ),
      BadRequestException,
      'Escolha um jogo liberado para a escola',
    );
    await falha(
      desafios.criar(
        massa.profA.id,
        turma.id,
        novo(10, somarDias(semanaAtual(), -7)),
      ),
      BadRequestException,
      'Escolha esta semana ou uma das próximas 4',
    );
    await falha(
      desafios.criar(
        massa.profA.id,
        turma.id,
        novo(10, somarDias(semanaAtual(), 35)),
      ),
      BadRequestException,
      'Escolha esta semana ou uma das próximas 4',
    );
    await falha(
      desafios.criar(
        massa.profA.id,
        turma.id,
        novo(10, somarDias(semanaAtual(), 1)),
      ),
      BadRequestException,
      'Escolha a segunda-feira da semana',
    );
    await source.getRepository(Turma).update(turma.id, { ativa: false });
    await falha(
      desafios.criar(massa.profA.id, turma.id, novo(10)),
      ConflictException,
      'Turma arquivada',
    );
  });

  it('cada aluno conta até 5 partidas; conclui ao terminar a partida e avisa alunos e professores', async () => {
    const turma = await turmaPronta('Teto');
    const desafio = await desafios.criar(massa.profA.id, turma.id, novo(8));
    notify.mockClear();
    await partidas(massa.alunoA1.id, 7);
    await partidas(massa.alunoA2.id, 2);
    // Outro jogo, partida não concluída e aluno de outra escola não contam.
    await partidas(massa.alunoA2.id, 3, { slug: 'caca-phishing' });
    await partidas(massa.alunoA2.id, 3, { completed: false });
    await partidas(massa.alunoB1.id, 5);
    await avaliacao.aoConcluirPartida({
      usuarioId: massa.alunoA2.id,
      slug: 'quiz-relampago',
    });
    let detalhe = await desafios.detalhe(massa.profA.id, turma.id, desafio.id);
    expect(detalhe.desafio).toMatchObject({
      status: 'em_andamento',
      progresso: { total: 7, meta: 8, alunos_que_jogaram: 2 },
    });
    expect(detalhe.contribuicoes).toEqual([
      expect.objectContaining({
        id: massa.alunoA1.id,
        name: 'Aluno A1',
        partidas: 7,
        contam: 5,
      }),
      expect.objectContaining({ id: massa.alunoA2.id, partidas: 2, contam: 2 }),
    ]);
    // Mais partidas de quem já bateu o teto não mudam nada.
    await partidas(massa.alunoA1.id, 4);
    await avaliacao.aoConcluirPartida({
      usuarioId: massa.alunoA1.id,
      slug: 'quiz-relampago',
    });
    expect(
      (
        await source
          .getRepository(TurmaDesafio)
          .findOneByOrFail({ id: desafio.id })
      ).status,
    ).toBe('em_andamento');

    await partidas(massa.alunoA2.id, 1);
    await avaliacao.aoConcluirPartida({
      usuarioId: massa.alunoA2.id,
      slug: 'quiz-relampago',
    });
    const fechado = await source
      .getRepository(TurmaDesafio)
      .findOneByOrFail({ id: desafio.id });
    expect(fechado).toMatchObject({ status: 'concluido', total_final: 8 });
    expect(fechado.concluido_em).toBeInstanceOf(Date);
    expect(fechado.aviso_conclusao_em).toBeInstanceOf(Date);
    const conclusao = avisos(`desafio-concluido:${desafio.id}`);
    expect(conclusao.map((n) => n.usuarioId).sort()).toEqual(
      [massa.alunoA1.id, massa.alunoA2.id, massa.profA.id].sort(),
    );
    expect(conclusao[0].title).toBe('A turma bateu o desafio da semana!');
    detalhe = await desafios.detalhe(massa.profA.id, turma.id, desafio.id);
    expect(detalhe.desafio).toMatchObject({
      status: 'concluido',
      situacao: 'concluido',
      pode_cancelar: false,
    });
    // Agendador e novas partidas não repetem a conclusão nem o aviso.
    notify.mockClear();
    await avaliacao.fecharPendentes();
    await avaliacao.avisarConclusoes();
    await avaliacao.aoConcluirPartida({
      usuarioId: massa.alunoA2.id,
      slug: 'quiz-relampago',
    });
    expect(avisos('desafio-concluido:')).toEqual([]);
  });

  it('avaliações simultâneas concluem uma vez só (linha travada)', async () => {
    const turma = await turmaPronta('Corrida');
    const desafio = await desafios.criar(massa.profA.id, turma.id, novo(5));
    notify.mockClear();
    await partidas(massa.alunoA1.id, 3);
    await partidas(massa.alunoA2.id, 3);
    const resultados = await Promise.all(
      Array.from({ length: 6 }, () => avaliacao.avaliar(desafio.id)),
    );
    expect(resultados.filter((r) => r === 'concluido')).toHaveLength(1);
    expect(resultados.filter((r) => r === null)).toHaveLength(5);
    const conclusao = avisos(`desafio-concluido:${desafio.id}`);
    expect(conclusao).toHaveLength(3);
    const fechado = await source
      .getRepository(TurmaDesafio)
      .findOneByOrFail({ id: desafio.id });
    expect(fechado.total_final).toBe(6);
  });

  it('fim da semana sem meta vira "não batido", sem aviso; aluno vê só as medalhas', async () => {
    const turma = await turmaPronta('Histórico');
    const repo = source.getRepository(TurmaDesafio);
    const passada = somarDias(semanaAtual(), -7);
    const retrasada = somarDias(semanaAtual(), -14);
    const linha = (semana: string, meta: number) => {
      const { inicio, fim } = limitesDaSemana(semana);
      return {
        turma_id: turma.id,
        criado_por: massa.profA.id,
        game_key: 'quiz-relampago',
        meta,
        semana_inicio: semana,
        semana_ativa: semana,
        comeca_em: inicio,
        termina_em: fim,
        status: 'em_andamento' as const,
        aviso_inicio_em: inicio,
      };
    };
    const naoBatido = await repo.save(linha(passada, 50));
    const batido = await repo.save(linha(retrasada, 5));
    const { inicio } = limitesDaSemana(retrasada);
    await partidas(massa.alunoA1.id, 3, {
      quando: new Date(inicio.getTime() + DIA),
    });
    await partidas(massa.alunoA2.id, 2, {
      quando: new Date(inicio.getTime() + 2 * DIA),
    });
    await partidas(massa.alunoA1.id, 1, {
      quando: limitesDaSemana(passada).inicio,
    });
    notify.mockClear();
    expect(await avaliacao.fecharPendentes()).toBeGreaterThanOrEqual(2);
    expect(await repo.findOneByOrFail({ id: naoBatido.id })).toMatchObject({
      status: 'nao_batido',
      total_final: 1,
      concluido_em: null,
    });
    const medalha = await repo.findOneByOrFail({ id: batido.id });
    expect(medalha.status).toBe('concluido');
    // Fechado depois do fim: a data da medalha fica dentro da semana.
    expect(medalha.concluido_em!.getTime()).toBeLessThan(
      limitesDaSemana(retrasada).fim.getTime(),
    );
    expect(avisos(`desafio-concluido:${naoBatido.id}`)).toEqual([]);

    const visao = await meu.ver(massa.alunoA1.id);
    expect(visao.atual).toBeNull();
    expect(visao.medalhas).toEqual([
      expect.objectContaining({
        id: batido.id,
        jogo_nome: 'Quiz Relâmpago',
        semana_inicio: retrasada,
        meta: 5,
      }),
    ]);
    // Encerrados não se cancelam nem mudam a meta.
    await falha(
      desafios.cancelar(massa.profA.id, turma.id, naoBatido.id),
      ConflictException,
      'Este desafio já terminou',
    );
    const lista = await desafios.listar(massa.profA.id, turma.id, {});
    expect(
      lista.items.map((d) => [d.id, d.situacao, d.progresso.total]),
    ).toEqual([
      [naoBatido.id, 'nao_batido', 1],
      [batido.id, 'concluido', 5],
    ]);
  });

  it('edita a meta só antes de começar; cancelar libera a semana', async () => {
    const turma = await turmaPronta('Edição');
    const proxima = somarDias(semanaAtual(), 7);
    const agendado = await desafios.criar(
      massa.profA.id,
      turma.id,
      novo(10, proxima),
    );
    expect(agendado).toMatchObject({ situacao: 'agendado', pode_editar: true });
    expect(avisos(`desafio-inicio:${agendado.id}`)).toEqual([]);
    const editado = await desafios.editar(
      massa.profA.id,
      turma.id,
      agendado.id,
      { meta: 30 },
    );
    expect(editado.meta).toBe(30);
    const atual = await desafios.criar(massa.profA.id, turma.id, novo(10));
    await falha(
      desafios.editar(massa.profA.id, turma.id, atual.id, { meta: 20 }),
      ConflictException,
      'A meta só pode mudar antes de a semana do desafio começar',
    );
    const cancelado = await desafios.cancelar(
      massa.profA.id,
      turma.id,
      atual.id,
    );
    expect(cancelado).toMatchObject({
      status: 'cancelado',
      situacao: 'cancelado',
    });
    await falha(
      desafios.cancelar(massa.profA.id, turma.id, atual.id),
      ConflictException,
      'Desafio já cancelado',
    );
    // Aluno deixa de ver o cancelado; a semana fica livre para outro.
    expect((await meu.ver(massa.alunoA1.id)).atual).toBeNull();
    const outro = await desafios.criar(massa.profA.id, turma.id, novo(12));
    expect(outro.id).not.toBe(atual.id);
    // Cancelamento também vale em turma arquivada; criar não.
    await source.getRepository(Turma).update(turma.id, { ativa: false });
    await desafios.cancelar(massa.profA.id, turma.id, agendado.id);
  });

  it('escopo: professor de outra escola, não vinculado e desafio de outra turma dão 404', async () => {
    const turma = await turmaPronta('Escopo');
    const desafio = await desafios.criar(massa.profA.id, turma.id, novo(10));
    for (const ator of [massa.profB.id, profA2.id]) {
      await falha(
        desafios.listar(ator, turma.id, {}),
        NotFoundException,
        'Turma não encontrada',
      );
      await falha(
        desafios.detalhe(ator, turma.id, desafio.id),
        NotFoundException,
        'Turma não encontrada',
      );
      await falha(
        desafios.cancelar(ator, turma.id, desafio.id),
        NotFoundException,
        'Turma não encontrada',
      );
    }
    const outra = await turmas.criar(massa.adminA.id, massa.escolaA.id, {
      nome: 'Outra',
      ano_letivo: 2026,
    });
    await falha(
      desafios.detalhe(massa.adminA.id, outra.id, desafio.id),
      NotFoundException,
      'Desafio não encontrado',
    );
    // Admin da escola vê; aluno de outra escola não vê nada da turma.
    expect(
      (await desafios.detalhe(massa.adminA.id, turma.id, desafio.id)).desafio
        .id,
    ).toBe(desafio.id);
    expect(await meu.ver(massa.alunoB1.id)).toEqual({
      atual: null,
      medalhas: [],
    });
  });

  it('aluno vê o progresso da turma e só a própria contribuição, sem nomes de colegas', async () => {
    const turma = await turmaPronta('Aluno');
    const desafio = await desafios.criar(massa.profA.id, turma.id, novo(20));
    await partidas(massa.alunoA1.id, 2);
    await partidas(massa.alunoA2.id, 9);
    const visao = await meu.ver(massa.alunoA1.id);
    expect(visao.atual).toMatchObject({
      id: desafio.id,
      jogo_nome: 'Quiz Relâmpago',
      meta: 20,
      total: 7,
      percentual: 35,
      minhas_partidas: 2,
      teto_por_aluno: 5,
      status: 'em_andamento',
    });
    const json = JSON.stringify(visao);
    expect(json).not.toContain('Aluno A2');
    expect(Object.keys(visao.atual!).sort()).toEqual(
      [
        'concluido_em',
        'game_key',
        'id',
        'jogo_nome',
        'meta',
        'minhas_partidas',
        'percentual',
        'status',
        'termina_em',
        'teto_por_aluno',
        'total',
      ].sort(),
    );
    expect((await meu.ver(massa.alunoA2.id)).atual?.minhas_partidas).toBe(5);
    // Professor e admin não usam a visão do aluno.
    expect(await meu.ver(massa.profA.id)).toEqual({
      atual: null,
      medalhas: [],
    });
    // Turma arquivada some para o aluno.
    await source.getRepository(Turma).update(turma.id, { ativa: false });
    expect(await meu.ver(massa.alunoA1.id)).toEqual({
      atual: null,
      medalhas: [],
    });
  });

  it('GET do aluno conclui na hora quando a meta já foi alcançada', async () => {
    const turma = await turmaPronta('Preguiçosa');
    const desafio = await desafios.criar(massa.profA.id, turma.id, novo(5));
    await partidas(massa.alunoA1.id, 5);
    const visao = await meu.ver(massa.alunoA1.id);
    expect(visao.atual).toMatchObject({ id: desafio.id, status: 'concluido' });
    expect(visao.medalhas.map((m) => m.id)).toContain(desafio.id);
  });
});
