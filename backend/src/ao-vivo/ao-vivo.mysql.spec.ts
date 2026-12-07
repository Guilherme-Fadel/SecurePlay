import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  falha,
  semear,
  turmaFixture,
  turmaIntegration,
  type Massa,
} from '../../test/fixtures/turma-fixture';
import { Empresa } from '../empresa/empresa.entity';
import { Challenge } from '../challenge/challenge.entity';
import { Question } from '../question/question.entity';
import { AulaQuiz } from '../conteudo/aula-quiz/aula-quiz.entity';
import {
  ArcadeGame,
  ArcadeGameType,
} from '../arcade/entities/arcade-game.entity';
import { Turma } from '../turma/entities/turma.entity';
import { TurmaAluno } from '../turma/entities/turma-aluno.entity';
import { TurmaModulo } from '../turma/entities/turma-modulo.entity';
import { TurmaProfessor } from '../turma/entities/turma-professor.entity';
import { TurmaAcessoService } from '../turma/turma-acesso.service';
import { CreateSalaAoVivo1795564800000 } from '../database/migrations/1795564800000-create-sala-ao-vivo';
import { MemoriaSalaAoVivoStore } from './ao-vivo-test-support';
import { AoVivoMotor } from './ao-vivo-motor';
import { AoVivoService } from './ao-vivo.service';
import { AoVivoAlunoService } from './ao-vivo-aluno.service';
import { AoVivoRegistroService } from './ao-vivo-registro.service';
import {
  FONTE_INDISPONIVEL,
  aulasComQuiz,
  carregarPerguntas,
  temasDoBanco,
} from './ao-vivo-perguntas';
import { SALA_NAO_ENCONTRADA } from './ao-vivo-erros';
import { SalaAoVivo } from './sala-ao-vivo.entity';
import { SalaAoVivoResultado } from './sala-ao-vivo-resultado.entity';

/**
 * MySQL descartável (o mesmo opt-in das turmas):
 * `RUN_TURMA_INTEGRATION=1 TURMA_MYSQL_PORT=... npx jest ao-vivo.mysql`.
 */
turmaIntegration('Modo ao vivo — MySQL', () => {
  let source: DataSource;
  let massa: Massa;
  let turma: Turma;
  let tema: Challenge;

  beforeAll(async () => {
    ({ source } = await turmaFixture({
      entidades: [
        AulaQuiz,
        Challenge,
        Question,
        ArcadeGame,
        SalaAoVivo,
        SalaAoVivoResultado,
      ],
      migracoes: [new CreateSalaAoVivo1795564800000()],
    }));
    massa = await semear(source);
    turma = await source
      .getRepository(Turma)
      .save({ empresa_id: massa.escolaA.id, nome: '5º A', ano_letivo: 2026 });
    await source.getRepository(TurmaModulo).save({
      turma_id: turma.id,
      modulo_id: massa.m1.id,
      posicao: 1,
    });
    await source
      .getRepository(TurmaProfessor)
      .save({ turma_id: turma.id, usuario_id: massa.profA.id });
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
    await source.getRepository(AulaQuiz).save([
      {
        aula_id: massa.aulas[0].id,
        text: 'Primeira',
        options: ['a', 'b'],
        correct_index: 1,
        order: 1,
      },
      {
        aula_id: massa.aulas[0].id,
        text: 'Segunda',
        options: ['c', 'd', 'e'],
        correct_index: 0,
        order: 2,
      },
      // Aula de um módulo fora da jornada da turma.
      {
        aula_id: massa.aulas[2].id,
        text: 'Fora',
        options: ['x', 'y'],
        correct_index: 0,
        order: 1,
      },
    ]);
    tema = await source.getRepository(Challenge).save({
      title: 'Senha de Herói',
      description: 'Tema',
      duration: 5,
      points: 10,
    });
    await source.getRepository(Question).save(
      Array.from({ length: 18 }, (_, i) => ({
        challenge_id: tema.id,
        text: `Pergunta ${i}`,
        options: ['sim', 'não'],
        correct_index: i % 2,
        order: i,
      })),
    );
    await source.getRepository(ArcadeGame).save({
      slug: 'quiz-relampago',
      game_type: ArcadeGameType.QUIZ,
      title: 'Quiz Relâmpago',
      description: 'Quiz',
      tag: 'Rodada',
      xp_base: 10,
      color: '#000000',
      color_dark: '#000000',
    });
  }, 60_000);

  afterAll(async () => {
    await source?.destroy();
  });

  it('migration cria as tabelas com a chave única da sala', async () => {
    const runner = source.createQueryRunner();
    try {
      expect(await runner.hasTable('sala_ao_vivo')).toBe(true);
      const tabela = await runner.getTable('sala_ao_vivo_resultado');
      expect(
        tabela?.foreignKeys.map((fk) => fk.referencedTableName).sort(),
      ).toEqual(['sala_ao_vivo', 'usuario']);
    } finally {
      await runner.release();
    }
  });

  it('perguntas: só aulas da jornada com quiz; banco só com o Quiz Relâmpago liberado', async () => {
    const aulas = await aulasComQuiz(source.manager, turma.id);
    expect(aulas).toEqual([
      expect.objectContaining({
        aula_id: massa.aulas[0].id,
        perguntas: 2,
        modulo_titulo: 'Senhas',
      }),
    ]);
    const daAula = await carregarPerguntas(source.manager, turma, {
      fonte: 'aula',
      fonteId: massa.aulas[0].id,
    });
    expect(daAula.perguntas).toEqual([
      { texto: 'Primeira', alternativas: ['a', 'b'], correta: 1 },
      { texto: 'Segunda', alternativas: ['c', 'd', 'e'], correta: 0 },
    ]);
    await falha(
      carregarPerguntas(source.manager, turma, {
        fonte: 'aula',
        fonteId: massa.aulas[2].id,
      }),
      BadRequestException,
      FONTE_INDISPONIVEL,
    );
    expect(await temasDoBanco(source.manager, massa.escolaA.id)).toEqual([
      { id: tema.id, titulo: 'Senha de Herói', perguntas: 15 },
    ]);
    const doBanco = await carregarPerguntas(source.manager, turma, {
      fonte: 'banco',
      fonteId: tema.id,
      quantidade: 15,
    });
    expect(doBanco.perguntas).toHaveLength(15);
    await source.getRepository(Empresa).update(massa.escolaA.id, {
      parametros_funcionalidades: { enabledGames: ['caca-phishing'] },
    } as never);
    expect(await temasDoBanco(source.manager, massa.escolaA.id)).toEqual([]);
    await source
      .getRepository(Empresa)
      .update(massa.escolaA.id, { parametros_funcionalidades: null });
  });

  it('fluxo completo: entrada com escopo real, encerramento grava e o relatório mostra nomes à gestão', async () => {
    const acesso = new TurmaAcessoService(source);
    const registro = new AoVivoRegistroService(source, acesso);
    const motor = new AoVivoMotor(new MemoriaSalaAoVivoStore(), registro);
    const professor = new AoVivoService(source, acesso, motor);
    const alunos = new AoVivoAlunoService(source, motor);
    await source
      .getRepository('Usuario')
      .update(massa.alunoA1.id, { nickname: 'Coruja' });

    const sala = await professor.criar(massa.profA.id, turma.id, {
      fonte: 'aula',
      fonte_id: massa.aulas[0].id,
      tempo: 10,
    });
    await expect(
      professor.criar(massa.profB.id, turma.id, {
        fonte: 'aula',
        fonte_id: massa.aulas[0].id,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await alunos.entrar(massa.alunoA1.id, sala.codigo);
    await alunos.entrar(massa.alunoA2.id, sala.codigo);
    // Aluno de outra escola (e o professor) não entram, mesmo com o código.
    await expect(alunos.entrar(massa.alunoB1.id, sala.codigo)).rejects.toThrow(
      SALA_NAO_ENCONTRADA,
    );
    await expect(alunos.entrar(massa.profA.id, sala.codigo)).rejects.toThrow(
      SALA_NAO_ENCONTRADA,
    );

    await professor.apresentar(massa.profA.id, sala.id);
    await professor.comandar(massa.profA.id, sala.id, 'iniciar');
    await alunos.responder(massa.alunoA1.id, sala.id, 0, 1);
    await alunos.responder(massa.alunoA2.id, sala.id, 0, 0);
    await professor.comandar(massa.profA.id, sala.id, 'proxima');
    await alunos.responder(massa.alunoA1.id, sala.id, 1, 0);
    const fim = await professor.encerrarPelaTurma(
      massa.adminA.id,
      turma.id,
      sala.id,
    );
    expect(fim.registro_id).toEqual(expect.any(Number));

    const lista = await registro.listar(massa.profA.id, turma.id, {});
    expect(lista.items).toEqual([
      expect.objectContaining({
        id: fim.registro_id,
        total_perguntas: 2,
        participantes: 2,
        fonte: 'aula',
        acerto_medio: 67,
      }),
    ]);
    const detalhe = await registro.detalhe(
      massa.adminA.id,
      turma.id,
      fim.registro_id!,
    );
    expect(
      detalhe.perguntas.map((p) => [p.percentual, p.distribuicao]),
    ).toEqual([
      [50, [1, 1]],
      [100, [1, 0, 0]],
    ]);
    expect(detalhe.alunos).toEqual([
      expect.objectContaining({
        id: massa.alunoA1.id,
        name: 'Aluno A1',
        apelido: 'Coruja',
        posicao: 1,
        acertos: 2,
        respondidas: 2,
      }),
      expect.objectContaining({
        id: massa.alunoA2.id,
        name: 'Aluno A2',
        posicao: 2,
        pontos: 0,
        respondidas: 1,
      }),
    ]);
    expect(detalhe.alunos[0].pontos).toBeGreaterThanOrEqual(1990);
    await falha(
      registro.detalhe(massa.profB.id, turma.id, fim.registro_id!),
      NotFoundException,
      'Turma não encontrada',
    );

    // Gravar de novo a mesma sala (chave única) devolve o mesmo registro.
    const salaRedis = await motor.store.ler(sala.id);
    expect(await registro.gravar(salaRedis!, [], Date.now())).toBe(
      fim.registro_id,
    );
    expect(await source.getRepository(SalaAoVivo).count()).toBe(1);

    // LGPD: a anonimização troca o apelido guardado.
    await source.query(
      'UPDATE sala_ao_vivo_resultado SET apelido = ? WHERE usuario_id = ?',
      ['Usuário anônimo', massa.alunoA1.id],
    );
    const depois = await registro.detalhe(
      massa.adminA.id,
      turma.id,
      fim.registro_id!,
    );
    expect(depois.alunos[0].apelido).toBe('Usuário anônimo');
  });
});
