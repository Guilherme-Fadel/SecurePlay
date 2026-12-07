const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { load, hooks, settle } = require('./helpers/react-hooks.cjs');

// A Palavra Secreta é conferida no servidor: o cliente só exibe o que vem pronto.
const logic = load('src/components/sections/HomePage/Challenges/games/palavraLogic.ts', {});
const plain = (value) => JSON.parse(JSON.stringify(value));
const GAMES_DIR = path.join(__dirname, '../src/components/sections/HomePage/Challenges/games');

test('a fase segue o estado da partida devolvido pelo servidor', () => {
  assert.equal(logic.phaseForRun({ status: 'playing', guesses: [] }), 'opening');
  assert.equal(logic.phaseForRun({ status: 'playing', guesses: [{ word: 'DADOS', states: [] }] }), 'playing');
  assert.equal(logic.phaseForRun({ status: 'won', guesses: [] }), 'result');
  assert.equal(logic.phaseForRun({ status: 'lost', guesses: [] }), 'result');
});

test('o teclado usa as cores do servidor, mantendo a melhor de cada letra', () => {
  const keys = logic.keyStatesFor([
    { word: 'DADOS', states: ['absent', 'present', 'absent', 'absent', 'present'] },
    { word: 'SINAL', states: ['correct', 'absent', 'present', 'present', 'absent'] },
  ]);
  assert.deepEqual(plain(keys), { D: 'absent', A: 'present', O: 'absent', S: 'correct', I: 'absent', N: 'present', L: 'absent' });
});

test('a dica só aparece quando o servidor a envia; antes o quadro diz quantos erros faltam', () => {
  const wrong = { word: 'DADOS', states: ['absent', 'present', 'absent', 'absent', 'present'] };
  const base = { hintAfterWrong: 3, guesses: [] };
  assert.equal(logic.hintTextFor(base), 'A dica aparece depois de 3 tentativas erradas. Faltam 3.');
  assert.equal(logic.hintTextFor({ ...base, guesses: [wrong, wrong] }), 'A dica aparece depois de 3 tentativas erradas. Falta 1.');
  assert.equal(logic.hintTextFor({ ...base, guesses: [wrong, wrong, wrong], hint: 'Ela protege a sua conta.' }), 'Ela protege a sua conta.');
  assert.equal(logic.hintTextFor(null), 'A dica aparece depois de 3 tentativas erradas. Faltam 3.');
});

test('erros da tentativa: palavra recusada, partida atualizada ou falha de rede', () => {
  const invalid = logic.classifyGuessError({ response: { status: 422, data: { message: 'Palavra não encontrada.' } } });
  assert.deepEqual(plain(invalid), { kind: 'invalid', message: 'Palavra não encontrada.' });
  assert.equal(logic.classifyGuessError({ response: { status: 400, data: { message: 'Partida encerrada.' } } }).kind, 'resync');
  assert.equal(logic.classifyGuessError({ response: { status: 409, data: { message: ['fora', 'de ordem'] } } }).message, 'fora de ordem');
  assert.deepEqual(plain(logic.classifyGuessError(new Error('Network Error'))), { kind: 'network', message: null });
  assert.equal(logic.classifyGuessError({ response: { status: 503 } }).kind, 'network');
  assert.equal(logic.classifyGuessError({ response: { status: 429 } }).kind, 'network');
});

test('o código do jogo no navegador não traz respostas nem sorteio local', () => {
  const sources = fs.readdirSync(GAMES_DIR)
    .filter((file) => /^palavra|^PalavraSecreta/i.test(file))
    .map((file) => fs.readFileSync(path.join(GAMES_DIR, file), 'utf8'))
    .join('\n');
  for (const forbidden of ['ANSWERS', 'getWordOfTheDay', 'evaluateGuess', 'localStorage', "'SENHA'", 'palavra-valid-words']) {
    assert.equal(sources.includes(forbidden), false, `não deveria conter ${forbidden}`);
  }
  assert.equal(fs.existsSync(path.join(__dirname, '../public/dictionaries')), false);
});

function loadRun(api) {
  const h = hooks();
  const services = {
    startRun: async (slug) => {
      api.starts.push(slug);
      return { runId: 'run-1', payload: api.server(), tokens: {}, ...(api.nivel ? { nivel: api.nivel } : {}) };
    },
    guessPalavra: async (runId, guess, attempt) => {
      api.guesses.push([runId, guess, attempt]);
      return api.reply(guess, attempt);
    },
  };
  const { usePalavraRun } = load('src/components/sections/HomePage/Challenges/games/usePalavraRun.ts', {
    react: h.react,
    '@/services/arcade': services,
    './palavraLogic': logic,
    '@/lib/nivelJogo': load('src/lib/nivelJogo.ts', {}),
  });
  return { h, use: () => h.render(() => usePalavraRun()) };
}

const playing = (guesses = []) => ({ wordLength: 5, maxAttempts: 6, hintAfterWrong: 3, guesses, status: 'playing' });
const DADOS = { word: 'DADOS', states: ['absent', 'present', 'absent', 'absent', 'present'] };
const httpError = (status, message) => Object.assign(new Error(message), { response: { status, data: { message } } });

test('usePalavraRun: abre a partida do servidor e envia a tentativa com o índice da linha', async () => {
  const api = {
    starts: [], guesses: [],
    server: () => playing(),
    reply: async () => ({ payload: playing([DADOS]), result: null }),
  };
  const { use } = loadRun(api);
  use();
  await settle();
  let state = use();
  assert.equal(state.phase, 'opening');
  assert.deepEqual(api.starts, ['termotech']);
  const outcome = await state.send('DADOS');
  assert.equal(outcome.ok, true);
  assert.equal(outcome.added, true);
  state = use();
  assert.deepEqual(plain(state.run.guesses), [DADOS]);
  assert.deepEqual(api.guesses, [['run-1', 'DADOS', 0]]);
});

test('usePalavraRun: palavra recusada e falha de rede não gastam a tentativa', async () => {
  const replies = [
    () => Promise.reject(httpError(422, 'Palavra não encontrada em português ou inglês.')),
    () => Promise.reject(new Error('Network Error')),
    () => Promise.resolve({ payload: playing([DADOS]), result: null }),
  ];
  const api = { starts: [], guesses: [], server: () => playing(), reply: () => replies.shift()() };
  const { use } = loadRun(api);
  use();
  await settle();
  const invalid = await use().send('ZZZZZ');
  assert.deepEqual(plain(invalid), { ok: false, kind: 'invalid', message: 'Palavra não encontrada em português ou inglês.' });
  const offline = await use().send('DADOS');
  assert.equal(offline.kind, 'network');
  assert.equal(use().run.guesses.length, 0);
  await use().send('DADOS');
  // O reenvio usa o mesmo índice: o servidor reconhece e não abre linha extra.
  assert.deepEqual(api.guesses.map((call) => call[2]), [0, 0, 0]);
});

test('usePalavraRun: partida encerrada em outra aba recarrega o estado do servidor', async () => {
  let server = playing();
  const api = {
    starts: [], guesses: [],
    server: () => server,
    reply: () => Promise.reject(httpError(400, 'Partida encerrada.')),
  };
  const { use } = loadRun(api);
  use();
  await settle();
  server = { ...playing([{ word: 'SENHA', states: Array(5).fill('correct') }]), status: 'won', answer: 'SENHA' };
  const outcome = await use().send('DADOS');
  assert.equal(outcome.kind, 'resync');
  const state = use();
  assert.equal(state.run.status, 'won');
  assert.equal(state.run.answer, 'SENHA');
  assert.equal(api.starts.length, 2);
});

test('usePalavraRun: erro ao abrir mostra a mensagem e permite tentar de novo', async () => {
  let fail = true;
  const api = {
    starts: [], guesses: [],
    server: () => {
      if (fail) throw httpError(404, 'Jogo não disponível para sua empresa');
      return { ...playing([DADOS]) };
    },
    reply: async () => ({}),
  };
  const { use } = loadRun(api);
  use();
  await settle();
  let state = use();
  assert.equal(state.phase, 'error');
  assert.equal(state.errorMsg, 'Jogo não disponível para sua empresa');
  fail = false;
  state.loadRun();
  await settle();
  assert.equal(use().phase, 'playing');
});

test('usePalavraRun: nível vem do start e a subida chega no resultado da última tentativa', async () => {
  const subida = { score: 100, xpEarned: 10, nivel: { nivel: 3, anterior: 2, subiu: true } };
  const api = {
    starts: [], guesses: [],
    nivel: { nivel: 2, nome: 'Médio' },
    server: () => playing(),
    reply: async () => ({ payload: { ...playing([{ word: 'SENHA', states: Array(5).fill('correct') }]), status: 'won', answer: 'SENHA' }, result: subida }),
  };
  const { use } = loadRun(api);
  use();
  await settle();
  assert.equal(use().nivel, 2);
  assert.equal(use().resultado, null);
  await use().send('SENHA');
  assert.equal(use().resultado.nivel.subiu, true);
});
