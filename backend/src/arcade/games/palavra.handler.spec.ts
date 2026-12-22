import {
  BadRequestException,
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  PalavraHandler,
  PalavraView,
  evaluatePalavraGuess,
  palavraScore,
  palavrasDoNivel,
  parametrosPalavra,
} from './palavra.handler';
import { PALAVRA_FACEIS } from './palavra-answers';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  PALAVRA_ANSWERS,
  PALAVRA_HINT_AFTER_WRONG,
  PalavraAnswer,
  isValidPalavraWord,
  normalizePalavraWord,
} from './palavra-words';
import { PalavraGuessDto } from '../dto/arcade.dto';

class TestPalavraHandler extends PalavraHandler {
  public fixture: PalavraAnswer = {
    word: 'SENHA',
    hint: 'Ela protege a sua conta.',
  };
  protected pickAnswer(): PalavraAnswer {
    return this.fixture;
  }
}

describe('PalavraHandler', () => {
  let handler: TestPalavraHandler;
  beforeEach(() => {
    handler = new TestPalavraHandler();
  });

  /** Joga a sequência no gabarito do servidor, como o store faz a cada tentativa. */
  const playAll = async (words: string[]) => {
    const run = await handler.buildRun();
    let key: unknown = run.answerKey;
    let view = run.payload as PalavraView;
    words.forEach((word, attempt) => {
      const played = handler.play(key, word, attempt);
      key = played.answerKey;
      view = played.view;
    });
    return { key, view };
  };

  it('não expõe a resposta no enunciado nem enquanto a partida está aberta', async () => {
    const run = await handler.buildRun();
    const payload = run.payload as PalavraView;
    expect(payload).toEqual({
      wordLength: 5,
      maxAttempts: 6,
      hintAfterWrong: 3,
      guesses: [],
      status: 'playing',
    });
    expect(JSON.stringify(payload)).not.toContain('SENHA');
    const { view } = await playAll(['DADOS', 'NUVEM']);
    expect(view.status).toBe('playing');
    expect(view).not.toHaveProperty('answer');
    expect(JSON.stringify(view)).not.toContain('SENHA');
  });

  it('sorteia entre as respostas do servidor, com uma das dicas da palavra', async () => {
    const real = new PalavraHandler();
    const byWord = new Map(PALAVRA_ANSWERS.map((a) => [a.word, a.hints]));
    const hintsSeen = new Map<string, Set<string>>();
    for (let i = 0; i < 400; i++) {
      const run = await real.buildRun();
      const { word, hint } = run.answerKey as PalavraAnswer;
      expect(byWord.get(word)).toContain(hint);
      expect(run.payload).not.toHaveProperty('hint');
      hintsSeen.set(word, (hintsSeen.get(word) ?? new Set()).add(hint));
    }
    // Com 400 sorteios, alguma palavra saiu com dicas diferentes.
    expect([...hintsSeen.values()].some((set) => set.size > 1)).toBe(true);
  });

  describe('dica', () => {
    it('só vai para o navegador depois de 3 tentativas erradas', async () => {
      const views: PalavraView[] = [];
      const run = await handler.buildRun();
      let key: unknown = run.answerKey;
      views.push(run.payload as PalavraView);
      ['DADOS', 'NUVEM', 'VIRUS', 'EMAIL'].forEach((word, attempt) => {
        const played = handler.play(key, word, attempt);
        key = played.answerKey;
        views.push(played.view);
      });
      expect(views.map((v) => v.hint ?? null)).toEqual([
        null,
        null,
        null,
        'Ela protege a sua conta.',
        'Ela protege a sua conta.',
      ]);
      expect(PALAVRA_HINT_AFTER_WRONG).toBe(3);
    });

    it('acertar cedo não revela a dica', async () => {
      const { view } = await playAll(['DADOS', 'SENHA']);
      expect(view.status).toBe('won');
      expect(view).not.toHaveProperty('hint');
    });
  });

  describe('lista de respostas', () => {
    const dictionary = new Set(
      readFileSync(join(__dirname, 'palavra-valid-words-5.txt'), 'utf8')
        .split(/\r?\n/)
        .filter(Boolean),
    );
    const normalizedWords = (text: string) =>
      normalizePalavraWord(text).split(/[^A-Z]+/);

    it('tem pelo menos 60 palavras de 5 letras, sem repetição', () => {
      const words = PALAVRA_ANSWERS.map((a) => a.word);
      expect(words.length).toBeGreaterThanOrEqual(60);
      expect(new Set(words).size).toBe(words.length);
      for (const word of words) expect(word).toMatch(/^[A-Z]{5}$/);
    });

    it('toda resposta está no próprio arquivo do dicionário', () => {
      const missing = PALAVRA_ANSWERS.map((a) => a.word).filter(
        (word) => !dictionary.has(word),
      );
      expect(missing).toEqual([]);
    });

    it('cada palavra tem duas dicas diferentes, únicas na lista e sem a resposta no texto', () => {
      const allHints = PALAVRA_ANSWERS.flatMap((a) => a.hints);
      expect(new Set(allHints).size).toBe(allHints.length);
      for (const { word, hints } of PALAVRA_ANSWERS) {
        expect(hints).toHaveLength(2);
        for (const hint of hints) {
          expect(hint.trim().length).toBeGreaterThan(10);
          expect(normalizedWords(hint)).not.toContain(word);
        }
      }
    });
  });

  it('calcula as cores no servidor, inclusive com letras repetidas', () => {
    expect(evaluatePalavraGuess('SENHA', 'SENHA')).toEqual(
      Array(5).fill('correct'),
    );
    expect(evaluatePalavraGuess('DADOS', 'SENHA')).toEqual([
      'absent',
      'present',
      'absent',
      'absent',
      'present',
    ]);
    // Só uma letra A na resposta: o segundo A da tentativa fica de fora.
    expect(evaluatePalavraGuess('AVISA', 'SINAL')).toEqual([
      'present',
      'absent',
      'present',
      'present',
      'absent',
    ]);
  });

  it('revela a resposta e marca vitória ao acertar', async () => {
    const { key, view } = await playAll(['DADOS', 'senha']);
    expect(view.status).toBe('won');
    expect(view.answer).toBe('SENHA');
    expect(view.guesses.map((g) => g.word)).toEqual(['DADOS', 'SENHA']);
    const result = handler.correct(key);
    expect(result.score).toBe(90);
    expect(result.feedback).toMatchObject({
      won: true,
      attempts: 2,
      answer: 'SENHA',
    });
  });

  it('derrota nas 6 tentativas vale 0 e revela a resposta', async () => {
    const { key, view } = await playAll([
      'DADOS',
      'NUVEM',
      'PIXEL',
      'MOUSE',
      'JOGOS',
      'VIRUS',
    ]);
    expect(view.status).toBe('lost');
    expect(view.answer).toBe('SENHA');
    expect(handler.correct(key).score).toBe(0);
  });

  it('pontua pela quantidade de tentativas', () => {
    expect([1, 2, 3, 4, 5, 6].map((n) => palavraScore('won', n))).toEqual([
      100, 90, 80, 70, 60, 50,
    ]);
    expect(palavraScore('lost', 6)).toBe(0);
  });

  it('normaliza acentos e caixa: "Botão" é a mesma tentativa que BOTAO', async () => {
    handler.fixture = { word: 'BOTAO', hint: 'Aperte.' };
    expect(normalizePalavraWord(' botão ')).toBe('BOTAO');
    const { view } = await playAll(['Botão']);
    expect(view.status).toBe('won');
  });

  describe('trapaças', () => {
    it('submeter vitória sem jogar: correct ignora o corpo e recusa partida em andamento', async () => {
      const run = await handler.buildRun();
      expect(() => handler.correct(run.answerKey)).toThrow(
        'Partida ainda em andamento.',
      );
      const { key } = await playAll(['DADOS']);
      expect(() => handler.correct(key)).toThrow(BadRequestException);
    });

    it('palavra fora do dicionário não gasta tentativa', async () => {
      const run = await handler.buildRun();
      expect(() => handler.play(run.answerKey, 'ZZZZZ', 0)).toThrow(
        UnprocessableEntityException,
      );
      expect((run.answerKey as { guesses: string[] }).guesses).toEqual([]);
      expect(isValidPalavraWord('ZZZZZ')).toBe(false);
      expect(isValidPalavraWord('SENHA')).toBe(true);
    });

    it('recusa tamanho, números e símbolos mesmo sem passar pelo DTO', async () => {
      const run = await handler.buildRun();
      for (const bad of ['SENH', 'SENHAS', 'SENH4', 'SE-HA', ''])
        expect(() => handler.play(run.answerKey, bad, 0)).toThrow(
          BadRequestException,
        );
      expect(() => handler.play(run.answerKey, 'SENHA', -1)).toThrow(
        'Tentativa inválida.',
      );
    });

    it('tentativa extra depois de perder ou de ganhar é recusada', async () => {
      const lost = await playAll([
        'DADOS',
        'NUVEM',
        'PIXEL',
        'MOUSE',
        'JOGOS',
        'VIRUS',
      ]);
      expect(() => handler.play(lost.key, 'SENHA', 6)).toThrow(
        'Partida encerrada.',
      );
      const won = await playAll(['SENHA']);
      expect(() => handler.play(won.key, 'DADOS', 1)).toThrow(
        'Partida encerrada.',
      );
    });

    it('pular ou repetir índice de tentativa não abre tentativa extra', async () => {
      const { key } = await playAll(['DADOS']);
      expect(() => handler.play(key, 'NUVEM', 3)).toThrow(ConflictException);
      expect(() => handler.play(key, 'NUVEM', 0)).toThrow(ConflictException);
    });

    it('reenvio idêntico (falha de rede) devolve o estado sem gastar tentativa', async () => {
      const { key } = await playAll(['DADOS']);
      const again = handler.play(key, 'DADOS', 0);
      expect(again.replay).toBe(true);
      expect(again.view.guesses).toHaveLength(1);
    });

    it('depois do fim só confirma o que já foi jogado', async () => {
      const { view } = await playAll(['SENHA']);
      expect(handler.replayFinished(view, 'senha', 0)).toBe(view);
      expect(() => handler.replayFinished(view, 'DADOS', 1)).toThrow(
        'Partida encerrada.',
      );
    });

    it('gabarito adulterado ou incompleto é recusado', () => {
      for (const key of [
        null,
        { word: 'SENHA' },
        { word: 'SEN', hint: '', guesses: [] },
        { word: 'SENHA', hint: '', guesses: Array(7).fill('DADOS') },
        { word: 'SENHA', hint: '', guesses: [1] },
      ])
        expect(() => handler.correct(key)).toThrow('Partida inválida.');
    });
  });
});

describe('PalavraGuessDto', () => {
  const check = (body: unknown) => {
    const dto = plainToInstance(PalavraGuessDto, body);
    return { dto, errors: validateSync(dto) };
  };

  it('aceita acentos e minúsculas, normalizando para A–Z', () => {
    const { dto, errors } = check({ guess: 'botão', attempt: 0 });
    expect(errors).toHaveLength(0);
    expect(dto.guess).toBe('BOTAO');
    expect(check({ guess: 'Ação!', attempt: 0 }).errors).not.toHaveLength(0);
  });

  it.each([
    [{ guess: 'SEN', attempt: 0 }],
    [{ guess: 'SENHAS', attempt: 0 }],
    [{ guess: 'SENH4', attempt: 0 }],
    [{ guess: 'SE HA', attempt: 0 }],
    [{ guess: 'x'.repeat(5000), attempt: 0 }],
    [{ guess: 12345, attempt: 0 }],
    [{ guess: ['SENHA'], attempt: 0 }],
    [{ guess: 'SENHA', attempt: 6 }],
    [{ guess: 'SENHA', attempt: -1 }],
    [{ guess: 'SENHA', attempt: 1.5 }],
    [{ guess: 'SENHA' }],
  ])('recusa %j', (body) => {
    expect(check(body).errors).not.toHaveLength(0);
  });
});

describe('PalavraHandler — parâmetros por nível (J8)', () => {
  const d = (nivel: 1 | 2 | 3, faixa: '6-8' | '9-10' = '9-10') => ({
    nivel,
    faixa,
    travado: false,
  });
  it('médio de 9 a 10 é o jogo de antes; fácil e 6 a 8 dão a dica antes', () => {
    expect(parametrosPalavra(d(2))).toEqual({
      dicaAposErros: PALAVRA_HINT_AFTER_WRONG,
      palavras: 'todas',
    });
    expect(parametrosPalavra(d(1))).toEqual({
      dicaAposErros: 2,
      palavras: 'faceis',
    });
    expect(parametrosPalavra(d(3))).toEqual({
      dicaAposErros: 4,
      palavras: 'desafio',
    });
    expect(parametrosPalavra(d(1, '6-8'))).toEqual({
      dicaAposErros: 1,
      palavras: 'faceis',
    });
    expect(parametrosPalavra(d(2, '6-8')).palavras).toBe('faceis');
  });
  it('palavras fáceis existem nas respostas; difícil usa as demais', () => {
    const respostas = new Set(PALAVRA_ANSWERS.map((a) => a.word));
    for (const word of PALAVRA_FACEIS) expect(respostas.has(word)).toBe(true);
    const faceis = palavrasDoNivel('faceis').map((a) => a.word);
    const desafio = palavrasDoNivel('desafio').map((a) => a.word);
    expect(faceis).toHaveLength(PALAVRA_FACEIS.size);
    expect(desafio.some((w) => PALAVRA_FACEIS.has(w))).toBe(false);
    expect(faceis.length + desafio.length).toBe(PALAVRA_ANSWERS.length);
  });
  it('sorteia no grupo do nível e mostra a dica após os erros do nível', async () => {
    const real = new PalavraHandler();
    for (let i = 0; i < 100; i++) {
      const run = await real.buildRun(1, d(1, '6-8'));
      expect(PALAVRA_FACEIS.has((run.answerKey as PalavraAnswer).word)).toBe(
        true,
      );
      expect(run.payload).toMatchObject({ hintAfterWrong: 1 });
    }
    const handler = new TestPalavraHandler();
    const run = await handler.buildRun(1, d(1, '6-8'));
    const played = handler.play(run.answerKey, 'DADOS', 0);
    expect(played.view.hint).toBe(handler.fixture.hint);
    // O gabarito guarda o nível: a próxima tentativa continua com a dica cedo.
    const again = handler.play(played.answerKey, 'NUVEM', 1);
    expect(again.view.hintAfterWrong).toBe(1);
  });
  it('partida antiga sem hintAfterWrong no gabarito segue com 3', () => {
    const handler = new TestPalavraHandler();
    const played = handler.play(
      { word: 'SENHA', hint: 'x', guesses: ['DADOS', 'NUVEM'] },
      'REDES',
      2,
    );
    expect(played.view).toMatchObject({ hintAfterWrong: 3, hint: 'x' });
    expect(() =>
      handler.play(
        { word: 'SENHA', hint: 'x', guesses: [], hintAfterWrong: 99 },
        'DADOS',
        0,
      ),
    ).toThrow(BadRequestException);
  });
});
