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
import { UsuarioAula } from '../../conteudo/usuario-aula/usuario-aula.entity';
import { Empresa } from '../../empresa/empresa.entity';
import { NotificationService } from '../../notification/notification.service';
import { Usuario } from '../../usuario/usuario.entity';
import { CreateTurmaTarefa1795046400000 } from '../../database/migrations/1795046400000-create-turma-tarefa';
import { Turma } from '../entities/turma.entity';
import { TurmaAulaAbertura } from '../entities/turma-aula-abertura.entity';
import { TurmaModulo } from '../entities/turma-modulo.entity';
import { TurmaAcessoService } from '../turma-acesso.service';
import { TurmaService } from '../turma.service';
import { TurmaTarefa } from './turma-tarefa.entity';
import { TarefasService } from './tarefas.service';
import { TarefasAvisosService } from './tarefas-avisos.service';
import { MinhasTarefasService } from './minhas-tarefas.service';
import { CriarTarefaDto } from './tarefas.dto';

const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;
const daqui = (ms: number) => new Date(Date.now() + ms);
const iso = (ms: number) => daqui(ms).toISOString();

turmaIntegration('Tarefas com prazo em MySQL descartável', () => {
  let source: DataSource;
  let massa: Massa;
  let turmas: TurmaService;
  let tarefas: TarefasService;
  let avisos: TarefasAvisosService;
  let minhas: MinhasTarefasService;
  let profA2: Usuario;
  let runSeq = 0;
  const notify = jest.fn((itens: unknown[]) => Promise.resolve(itens.length));

  beforeAll(async () => {
    ({ source } = await turmaFixture({
      entidades: [TurmaTarefa, ArcadeGame, ArcadeRun],
      migracoes: [new CreateTurmaTarefa1795046400000()],
    }));
    massa = await semear(source);
    const audit = new AdminAuditService(source);
    const acesso = new TurmaAcessoService(source);
    turmas = new TurmaService(source, audit);
    avisos = new TarefasAvisosService(source, {
      notify,
    } as unknown as NotificationService);
    tarefas = new TarefasService(source, acesso, audit, avisos);
    minhas = new MinhasTarefasService(source, acesso);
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
    // Escola A não libera o Caça ao Phishing.
    await source.getRepository(Empresa).update(massa.escolaA.id, {
      parametros_funcionalidades: {
        rankingEnabled: true,
        globalRankingEnabled: false,
        achievementsEnabled: false,
        enabledGames: ['quiz-relampago'],
      },
    });
  }, 60_000);

  afterAll(async () => {
    await source?.destroy();
  });

  beforeEach(() => notify.mockClear());

  const [a11, a12, a21] = [0, 1, 2].map((i) => () => massa.aulas[i].id);

  /** Turma com profA, os dois alunos da escola A, os módulos m1 e m2 e a primeira aula aberta. */
  async function turmaPronta(nome: string) {
    // Aluno fica em uma turma por vez: cada caso começa sem progresso anterior.
    await source.createQueryBuilder().delete().from(UsuarioAula).execute();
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
    await source.getRepository(TurmaModulo).delete({ turma_id: turma.id });
    await source.getRepository(TurmaModulo).insert([
      { turma_id: turma.id, modulo_id: massa.m1.id, posicao: 1 },
      { turma_id: turma.id, modulo_id: massa.m2.id, posicao: 2 },
    ]);
    await source.getRepository(TurmaAulaAbertura).insert({
      turma_id: turma.id,
      aula_id: a11(),
      abre_em: new Date(Date.now() - DIA),
      definido_por_id: massa.profA.id,
    });
    return turma;
  }

  const deAula = (aulaId: number, extra: Partial<CriarTarefaDto> = {}) =>
    ({
      tipo: 'aula',
      aula_id: aulaId,
      prazo: iso(3 * DIA),
      ...extra,
    }) as CriarTarefaDto;
  const deJogo = (gameKey: string, extra: Partial<CriarTarefaDto> = {}) =>
    ({
      tipo: 'jogo',
      game_key: gameKey,
      prazo: iso(3 * DIA),
      ...extra,
    }) as CriarTarefaDto;

  async function concluirAula(usuarioId: number, aulaId: number, quando: Date) {
    await source.getRepository(UsuarioAula).save({
      usuario_id: usuarioId,
      aula_id: aulaId,
      completed: true,
      completed_at: quando,
    });
  }

  async function partida(usuarioId: number, slug: string, quando: Date) {
    await source.getRepository(ArcadeRun).save({
      run_id: `00000000-0000-4000-8000-${String(++runSeq).padStart(12, '0')}`,
      usuario_id: usuarioId,
      slug,
      game_type: ArcadeGameType.QUIZ,
      xp_base: 10,
      expires_at: quando,
      submitted_at: quando,
      completed: true,
    });
  }

  it('cria tarefa de aula aberta, avisa os alunos e conta conclusão anterior como no prazo', async () => {
    const turma = await turmaPronta('Aula aberta');
    await concluirAula(massa.alunoA1.id, a11(), new Date(Date.now() - 2 * DIA));
    const tarefa = await tarefas.criar(
      massa.profA.id,
      turma.id,
      deAula(a11(), {
        instrucao: '  <b>Leiam</b> com calma  ',
      }),
    );
    expect(tarefa).toMatchObject({
      tipo: 'aula',
      aula_id: a11(),
      modulo_id: massa.m1.id,
      titulo: 'Senhas fortes',
      titulo_personalizado: false,
      instrucao: '<b>Leiam</b> com calma',
      situacao: 'em_andamento',
      contagem: { no_prazo: 1, atrasadas: 0, pendentes: 1, total_alunos: 2 },
    });
    expect(notify).toHaveBeenCalledTimes(1);
    const enviados = notify.mock.calls[0][0] as Array<Record<string, unknown>>;
    expect(enviados.map((n) => n.usuarioId).sort()).toEqual(
      [massa.alunoA1.id, massa.alunoA2.id].sort(),
    );
    expect(enviados[0]).toMatchObject({
      type: 'turma',
      title: 'Nova tarefa: Senhas fortes',
      link: `/aprender/${massa.m1.id}/${a11()}`,
      groupKey: `tarefa-nova:${tarefa.id}`,
      mode: 'once',
    });
    const linha = await source
      .getRepository(TurmaTarefa)
      .findOneByOrFail({ id: tarefa.id });
    expect(linha.aviso_inicio_em).not.toBeNull();
    expect(linha.criada_por).toBe(massa.profA.id);
    await source
      .getRepository(AdminAuditEvent)
      .findOneByOrFail({ alvo_id: turma.id, acao: 'turma.tarefa_criada' });
    // Rodada do agendador não repete o aviso.
    notify.mockClear();
    await avisos.avisarInicio();
    expect(notify).not.toHaveBeenCalled();
  });

  it('recusa aula fechada, fora da jornada ou que só abre depois do início', async () => {
    const turma = await turmaPronta('Aula fechada');
    await falha(
      tarefas.criar(massa.profA.id, turma.id, deAula(a12())),
      ConflictException,
      'Esta aula ainda está fechada para a turma. Abra ou agende a aula na Jornada antes de criar a tarefa.',
    );
    await source.getRepository(TurmaAulaAbertura).insert({
      turma_id: turma.id,
      aula_id: a21(),
      abre_em: daqui(2 * DIA),
      definido_por_id: massa.profA.id,
    });
    await falha(
      tarefas.criar(massa.profA.id, turma.id, deAula(a21())),
      ConflictException,
      'Esta aula só abre para a turma depois do início da tarefa. Comece a tarefa depois da abertura ou abra a aula na Jornada.',
    );
    await source.getRepository(TurmaModulo).delete({
      turma_id: turma.id,
      modulo_id: massa.m2.id,
    });
    await falha(
      tarefas.criar(massa.profA.id, turma.id, deAula(a21())),
      BadRequestException,
      'Escolha uma aula da jornada da turma',
    );
    expect(notify).not.toHaveBeenCalled();
  });

  it('tarefa agendada avisa só quando começa; aluno não vê antes', async () => {
    const turma = await turmaPronta('Agendada');
    await source.getRepository(TurmaAulaAbertura).insert({
      turma_id: turma.id,
      aula_id: a12(),
      abre_em: daqui(DIA),
      definido_por_id: massa.profA.id,
    });
    const tarefa = await tarefas.criar(
      massa.profA.id,
      turma.id,
      deAula(a12(), { comeca_em: iso(DIA + HORA), prazo: iso(4 * DIA) }),
    );
    expect(tarefa.situacao).toBe('agendada');
    expect(notify).not.toHaveBeenCalled();
    expect((await minhas.listar(massa.alunoA2.id)).pendentes).toEqual([]);
    await avisos.avisarInicio(undefined, daqui(DIA + 2 * HORA));
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('jogo: só os liberados para a escola; partida antes do início não conta; depois do prazo é atraso', async () => {
    const turma = await turmaPronta('Jogo');
    await falha(
      tarefas.criar(massa.profA.id, turma.id, deJogo('caca-phishing')),
      BadRequestException,
      'Escolha um jogo liberado para a escola',
    );
    await partida(massa.alunoA1.id, 'quiz-relampago', daqui(-HORA));
    const tarefa = await tarefas.criar(
      massa.profA.id,
      turma.id,
      deJogo('quiz-relampago', { titulo: 'Treino de sexta' }),
    );
    expect(tarefa).toMatchObject({
      titulo: 'Treino de sexta',
      alvo_nome: 'Quiz Relâmpago',
      contagem: { no_prazo: 0, atrasadas: 0, pendentes: 2 },
    });
    await partida(massa.alunoA1.id, 'quiz-relampago', daqui(HORA));
    await partida(massa.alunoA2.id, 'quiz-relampago', daqui(5 * DIA));
    const { tarefa: resumo, alunos } = await tarefas.acompanhamento(
      massa.profA.id,
      turma.id,
      tarefa.id,
    );
    expect(resumo.contagem).toEqual({
      no_prazo: 1,
      atrasadas: 1,
      pendentes: 0,
      total_alunos: 2,
    });
    expect(alunos.map((a) => [a.id, a.status, a.name])).toEqual([
      [massa.alunoA1.id, 'no_prazo', 'Aluno A1'],
      [massa.alunoA2.id, 'atrasada', 'Aluno A2'],
    ]);
  });

  it('escopo: professor de outra escola ou não vinculado e tarefa de outra turma dão 404', async () => {
    const turma = await turmaPronta('Escopo');
    const outra = await turmaPronta('Escopo outra');
    const tarefa = await tarefas.criar(massa.profA.id, turma.id, deAula(a11()));
    for (const profId of [massa.profB.id, profA2.id]) {
      await falha(
        tarefas.listar(profId, turma.id, {}),
        NotFoundException,
        'Turma não encontrada',
      );
      await falha(
        tarefas.acompanhamento(profId, turma.id, tarefa.id),
        NotFoundException,
        'Turma não encontrada',
      );
      await falha(
        tarefas.criar(profId, turma.id, deAula(a11())),
        NotFoundException,
        'Turma não encontrada',
      );
      await falha(
        tarefas.cancelar(profId, turma.id, tarefa.id),
        NotFoundException,
        'Turma não encontrada',
      );
    }
    // Professor da outra turma não alcança a tarefa trocando o id da turma na URL.
    await falha(
      tarefas.acompanhamento(massa.profA.id, outra.id, tarefa.id),
      NotFoundException,
      'Tarefa não encontrada',
    );
    await falha(
      tarefas.editar(massa.profA.id, outra.id, tarefa.id, {
        prazo: iso(5 * DIA),
      }),
      NotFoundException,
      'Tarefa não encontrada',
    );
    // Admin da escola gerencia sem vínculo.
    const lista = await tarefas.listar(massa.adminA.id, turma.id, {});
    expect(lista.items.map((t) => t.id)).toEqual([tarefa.id]);
  });

  it('aluno vê só as tarefas da própria turma, sem dados de colegas', async () => {
    const turma = await turmaPronta('Aluno vê');
    const tarefa = await tarefas.criar(massa.profA.id, turma.id, deAula(a11()));
    const doA2 = await minhas.listar(massa.alunoA2.id);
    expect(doA2.pendentes).toHaveLength(1);
    expect(doA2.pendentes[0]).toEqual({
      id: tarefa.id,
      tipo: 'aula',
      titulo: 'Senhas fortes',
      instrucao: null,
      comeca_em: tarefa.comeca_em,
      prazo: tarefa.prazo,
      status: 'pendente',
      feita_em: null,
      com_atraso: false,
      aula_id: a11(),
      modulo_id: massa.m1.id,
      game_key: null,
    });
    expect(await minhas.listar(massa.alunoB1.id)).toEqual({
      pendentes: [],
      concluidas: [],
    });
    expect(await minhas.listar(massa.profA.id)).toEqual({
      pendentes: [],
      concluidas: [],
    });
    await concluirAula(massa.alunoA2.id, a11(), new Date());
    const depois = await minhas.listar(massa.alunoA2.id);
    expect(depois.pendentes).toEqual([]);
    expect(depois.concluidas.map((t) => [t.id, t.status])).toEqual([
      [tarefa.id, 'feita'],
    ]);
  });

  it('prazo vencido sem fazer fica "atrasada" para o aluno e "pendente" para o professor', async () => {
    const turma = await turmaPronta('Vencida');
    const tarefa = await tarefas.criar(massa.profA.id, turma.id, deAula(a11()));
    await source
      .getRepository(TurmaTarefa)
      .update(tarefa.id, { prazo: daqui(-HORA) });
    expect((await minhas.listar(massa.alunoA2.id)).pendentes[0].status).toBe(
      'atrasada',
    );
    const encerradas = await tarefas.listar(massa.profA.id, turma.id, {
      situacao: 'encerradas',
    });
    expect(encerradas.items.map((t) => [t.id, t.situacao])).toEqual([
      [tarefa.id, 'encerrada'],
    ]);
    expect((await tarefas.listar(massa.profA.id, turma.id, {})).items).toEqual(
      [],
    );
    const { alunos } = await tarefas.acompanhamento(
      massa.profA.id,
      turma.id,
      tarefa.id,
    );
    expect(alunos.every((a) => a.status === 'pendente')).toBe(true);
  });

  it('edita prazo e instrução, cancela e esconde do aluno', async () => {
    const turma = await turmaPronta('Editar');
    const tarefa = await tarefas.criar(
      massa.profA.id,
      turma.id,
      deAula(a11(), {
        instrucao: 'Antiga',
      }),
    );
    const novoPrazo = daqui(10 * DIA);
    const editada = await tarefas.editar(massa.profA.id, turma.id, tarefa.id, {
      prazo: novoPrazo.toISOString(),
      instrucao: '   ',
    });
    expect(editada.instrucao).toBeNull();
    expect(new Date(editada.prazo).getTime()).toBe(
      Math.floor(novoPrazo.getTime() / 1000) * 1000,
    );
    await falha(
      tarefas.editar(massa.profA.id, turma.id, tarefa.id, {
        prazo: iso(-HORA),
      }),
      BadRequestException,
      'O prazo precisa ser depois do início',
    );
    await falha(
      tarefas.editar(massa.profA.id, turma.id, tarefa.id, {
        prazo: iso(401 * DIA),
      }),
      BadRequestException,
      'O prazo pode ser de no máximo 400 dias',
    );
    const cancelada = await tarefas.cancelar(
      massa.profA.id,
      turma.id,
      tarefa.id,
    );
    expect(cancelada.situacao).toBe('cancelada');
    await falha(
      tarefas.cancelar(massa.profA.id, turma.id, tarefa.id),
      ConflictException,
      'Tarefa já cancelada',
    );
    await falha(
      tarefas.editar(massa.profA.id, turma.id, tarefa.id, { instrucao: 'x' }),
      ConflictException,
      'Tarefa cancelada',
    );
    expect((await minhas.listar(massa.alunoA1.id)).pendentes).toEqual([]);
    expect(
      (
        await tarefas.listar(massa.profA.id, turma.id, {
          situacao: 'canceladas',
        })
      ).items.map((t) => t.id),
    ).toEqual([tarefa.id]);
  });

  it('turma arquivada não aceita tarefa nova e some para o aluno', async () => {
    const turma = await turmaPronta('Arquivada');
    await tarefas.criar(massa.profA.id, turma.id, deAula(a11()));
    await source.getRepository(Turma).update(turma.id, { ativa: false });
    await falha(
      tarefas.criar(massa.profA.id, turma.id, deAula(a11())),
      ConflictException,
      'Turma arquivada',
    );
    expect((await minhas.listar(massa.alunoA1.id)).pendentes).toEqual([]);
  });

  it('limite de 100 abertas por turma vale também para criações simultâneas', async () => {
    const turma = await turmaPronta('Limite');
    const base = {
      turma_id: turma.id,
      criada_por: massa.profA.id,
      tipo: 'jogo' as const,
      game_key: 'quiz-relampago',
      comeca_em: new Date(),
      status: 'aberta' as const,
      aviso_inicio_em: new Date(),
    };
    await source.getRepository(TurmaTarefa).insert([
      ...Array.from({ length: 98 }, () => ({ ...base, prazo: daqui(DIA) })),
      // Vencida e cancelada não contam.
      { ...base, prazo: daqui(-DIA) },
      { ...base, prazo: daqui(DIA), status: 'cancelada' as const },
    ]);
    const resultados = await Promise.allSettled([
      tarefas.criar(massa.profA.id, turma.id, deJogo('quiz-relampago')),
      tarefas.criar(massa.profA.id, turma.id, deJogo('quiz-relampago')),
      tarefas.criar(massa.profA.id, turma.id, deJogo('quiz-relampago')),
    ]);
    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    const recusas = resultados.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );
    expect(recusas).toHaveLength(1);
    expect(recusas[0].reason).toBeInstanceOf(ConflictException);
  });

  it('lembrete "vence amanhã" só para quem não fez e uma vez por prazo', async () => {
    const turma = await turmaPronta('Lembrete');
    const tarefa = await tarefas.criar(massa.profA.id, turma.id, deAula(a11()));
    await source.getRepository(TurmaTarefa).update(tarefa.id, {
      prazo: daqui(20 * HORA),
      created_at: daqui(-3 * DIA),
    });
    await concluirAula(massa.alunoA1.id, a11(), new Date());
    notify.mockClear();
    await avisos.lembrarPrazos();
    const deste = notify.mock.calls
      .flatMap(
        (call) => call[0] as Array<{ usuarioId: number; groupKey: string }>,
      )
      .filter((n) => n.groupKey.startsWith(`tarefa-lembrete:${tarefa.id}:`));
    expect(deste.map((n) => n.usuarioId)).toEqual([massa.alunoA2.id]);
    notify.mockClear();
    await avisos.lembrarPrazos();
    const repetidos = notify.mock.calls
      .flatMap((call) => call[0] as Array<{ groupKey: string }>)
      .filter((n) => n.groupKey.startsWith(`tarefa-lembrete:${tarefa.id}:`));
    expect(repetidos).toEqual([]);
  });
});
