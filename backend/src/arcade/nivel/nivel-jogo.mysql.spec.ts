import { arcadeFixture } from '../../../test/fixtures/arcade-fixture';
import { Usuario } from '../../usuario/usuario.entity';
import { Empresa } from '../../empresa/empresa.entity';
import { Turma } from '../../turma/entities/turma.entity';
import { TurmaAluno } from '../../turma/entities/turma-aluno.entity';
import { ArcadeNivelAluno } from '../entities/arcade-nivel-aluno.entity';
import { ArcadeRun } from '../entities/arcade-run.entity';
import { resolveCompanyParameters } from '../../config/features';
import type { QuizAnswerDto } from '../dto/arcade.dto';

const isolated =
  process.env.RUN_ARCADE_INTEGRATION === '1' ? describe : describe.skip;

isolated('nível adaptativo (J8) no MySQL/Redis reais', () => {
  let f: Awaited<ReturnType<typeof arcadeFixture>>;
  beforeAll(async () => {
    f = await arcadeFixture();
    await f.source.getRepository(Empresa).update(f.company.id, {
      parametros_funcionalidades: resolveCompanyParameters(),
    });
  }, 60_000);
  afterAll(async () => {
    f?.submissions.onModuleDestroy();
    f?.completions.onModuleDestroy();
    f?.redis.onModuleDestroy();
    if (f?.source.isInitialized) await f.source.destroy();
  });

  let sequencia = 0;
  const novoAluno = async (turma?: Partial<Turma>) => {
    const aluno = await f.source.getRepository(Usuario).save({
      name: `Aluno J8 ${++sequencia}`,
      password: 'fixture-unused',
      empresa_id: f.company.id,
    });
    await f.unlockQuiz(aluno.id);
    if (turma) {
      const salva = await f.source.getRepository(Turma).save({
        empresa_id: f.company.id,
        nome: `Turma J8 ${sequencia}`,
        ano_letivo: 2026,
        ativa: true,
        ...turma,
      });
      await f.source.getRepository(TurmaAluno).insert({
        usuario_id: aluno.id,
        turma_id: salva.id,
        entrou_em: new Date(),
      });
    }
    return aluno;
  };

  const partida = async (usuario: number, acertar: boolean) => {
    await f.tokens.refillToCap(usuario);
    const run = await f.arcade.start(usuario, 'quiz-relampago');
    const perguntas = (run.payload as { questions: Array<{ id: number }> })
      .questions;
    const quizAnswers: QuizAnswerDto[] = perguntas.map((q) => ({
      questionId: q.id,
      selectedIndex: acertar ? 0 : 1,
    }));
    const resultado = await f.arcade.submit(usuario, run.runId, {
      quizAnswers,
    });
    return { run, perguntas, resultado };
  };

  const nivelSalvo = (usuario: number) =>
    f.source
      .getRepository(ArcadeNivelAluno)
      .findOneBy({ usuario_id: usuario, game_key: 'quiz-relampago' });

  it('aluno sem turma joga no médio de 9 a 10 anos (o jogo de antes)', async () => {
    const aluno = await novoAluno();
    const { run, perguntas } = await partida(aluno.id, true);
    expect(run).toMatchObject({ nivel: { nivel: 2, nome: 'Médio' } });
    expect(perguntas).toHaveLength(8);
    expect((run.payload as { tempoSegundos: number }).tempoSegundos).toBe(60);
  }, 20_000);

  it('turma de 6 a 8: começa no fácil, sobe uma vez e para no médio', async () => {
    const aluno = await novoAluno({ faixa_etaria: '6-8' });
    const lista = await f.arcade.listGames(aluno.id);
    expect(lista.find((g) => g.slug === 'quiz-relampago')).toMatchObject({
      nivel: { nivel: 1, nome: 'Fácil' },
      roundSize: 5,
      roundSeconds: 100,
    });
    const resultados = [];
    for (let i = 0; i < 3; i++) resultados.push(await partida(aluno.id, true));
    expect(resultados[0].perguntas).toHaveLength(5);
    expect(resultados.map((r) => r.resultado.nivel?.subiu)).toEqual([
      false,
      false,
      true,
    ]);
    expect((await nivelSalvo(aluno.id))?.nivel).toBe(2);
    for (let i = 0; i < 3; i++) await partida(aluno.id, true);
    const salvo = await nivelSalvo(aluno.id);
    expect(salvo?.nivel).toBe(2);
    expect(salvo?.historico).toHaveLength(5);
    // A dificuldade usada fica gravada na partida.
    const ultima = await f.source.getRepository(ArcadeRun).findOne({
      where: { usuario_id: aluno.id },
      order: { id: 'DESC' },
    });
    expect(ultima?.dificuldade).toEqual({
      nivel: 2,
      faixa: '6-8',
      travado: false,
    });
  }, 40_000);

  it('nível travado pela turma: joga no nível travado e a adaptação não muda', async () => {
    const aluno = await novoAluno({ faixa_etaria: '9-10', nivel_jogos: 1 });
    for (let i = 0; i < 4; i++) {
      const { run, resultado } = await partida(aluno.id, true);
      expect(run.nivel).toEqual({ nivel: 1, nome: 'Fácil' });
      expect(resultado.nivel?.subiu).toBe(false);
    }
    const salvo = await nivelSalvo(aluno.id);
    expect(salvo?.nivel).toBe(2);
    expect(salvo?.historico.map((p) => p.nivel)).toEqual([1, 1, 1, 1]);
  }, 40_000);

  it('desce com acerto baixo e reenvio da partida não conta duas vezes', async () => {
    const aluno = await novoAluno();
    let ultima: Awaited<ReturnType<typeof partida>> | undefined;
    for (let i = 0; i < 3; i++) ultima = await partida(aluno.id, false);
    expect((await nivelSalvo(aluno.id))?.nivel).toBe(1);
    // A mensagem de descida nunca aparece: só o nível novo.
    expect(ultima?.resultado.nivel).toMatchObject({ nivel: 1, subiu: false });
    const replay = await f.arcade.submit(aluno.id, ultima!.run.runId, {
      quizAnswers: [],
    });
    expect(replay).toEqual(ultima!.resultado);
    expect((await nivelSalvo(aluno.id))?.historico).toHaveLength(3);
  }, 40_000);

  it('turma arquivada volta ao padrão de 9 a 10 anos', async () => {
    const aluno = await novoAluno({ faixa_etaria: '6-8', ativa: false });
    const { run } = await partida(aluno.id, true);
    expect(run.nivel).toEqual({ nivel: 2, nome: 'Médio' });
  }, 20_000);
});
