// Dificuldade adaptativa (J8) no lado do aluno: o nível vem do servidor e só a subida vira mensagem.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { load, hooks } = require('./helpers/react-hooks.cjs');

const nivelJogo = load('src/lib/nivelJogo.ts', {});
const { arcadeResultNote } = load('src/lib/arcadeReward.ts', { '@/lib/nivelJogo': nivelJogo });
const games = load('src/components/sections/HomePage/Challenges/games.ts', {});

function nodes(node) {
  if (!node || typeof node !== 'object') return [];
  const children = [node.props?.children].flat(Infinity);
  return [node, ...children.flatMap(nodes)];
}

test('rótulo do nível mostra número e nome', () => {
  assert.equal(nivelJogo.rotuloDoNivel(1), 'Nível 1 · Fácil');
  assert.equal(nivelJogo.rotuloDoNivel(2), 'Nível 2 · Médio');
  assert.equal(nivelJogo.rotuloDoNivel(3), 'Nível 3 · Difícil');
});

test('mensagem só quando sobe; descer ou manter não mostra nada', () => {
  assert.match(nivelJogo.mensagemDeSubida({ nivel: 3, anterior: 2, subiu: true }), /^Você subiu para o Nível 3 · Difícil!/);
  assert.equal(nivelJogo.mensagemDeSubida({ nivel: 1, anterior: 2, subiu: false }), null);
  assert.equal(nivelJogo.mensagemDeSubida({ nivel: 2, anterior: 2, subiu: false }), null);
  assert.equal(nivelJogo.mensagemDeSubida(undefined), null);
  assert.equal(nivelJogo.mensagemDeSubida({ nivel: 7, subiu: true }), null);
});

test('nota do resultado junta subida e XP reduzido, sem texto negativo ao descer', () => {
  const base = { multiplier: 1, playsToday: 1, xpBase: 50 };
  assert.equal(arcadeResultNote({ ...base, nivel: { nivel: 1, anterior: 2, subiu: false } }), undefined);
  assert.equal(arcadeResultNote(base), undefined);
  const subiu = arcadeResultNote({ ...base, nivel: { nivel: 2, anterior: 1, subiu: true } });
  assert.match(subiu, /Nível 2 · Médio/);
  const reduzida = arcadeResultNote({ multiplier: 0.5, playsToday: 2, xpBase: 50, nivel: { nivel: 2, anterior: 1, subiu: true } }, true);
  assert.match(reduzida, /^Você subiu .* 2ª vez hoje: XP reduzido para 50% da base de 50\.$/);
});

test('faixa 6 a 8 trava no máximo no Médio', () => {
  assert.deepEqual([...nivelJogo.niveisDaFaixa('6-8')], [1, 2]);
  assert.deepEqual([...nivelJogo.niveisDaFaixa('9-10')], [1, 2, 3]);
  assert.equal(nivelJogo.nivelNaFaixa(3, '6-8'), 2);
  assert.equal(nivelJogo.nivelNaFaixa(null, '6-8'), null);
  assert.equal(nivelJogo.nivelDoSelect('auto'), null);
  assert.equal(nivelJogo.nivelDoSelect('3'), 3);
});

test('carta do jogo mostra o nível do servidor ao lado de "Não usa ficha"', () => {
  const h = hooks();
  const { GameDeckFace } = load('src/components/sections/HomePage/Challenges/GameDeckCard.tsx', {
    react: h.react,
    './world/GameIcons': { LockKeyhole: 'svg' },
    './games': games,
    './gameDeckTheme': { deckToneFor: () => 'blue' },
    './gameDeckLayout': { cardNumber: () => '01/04', poseTransform: () => '' },
    '@/lib/nivelJogo': nivelJogo,
  });
  const selos = (game) => nodes(h.render(() => GameDeckFace({ game, index: 0, total: 4 })))
    .filter((node) => node.props?.className === 'dk-foot')
    .flatMap((node) => [node.props.children].flat().map((span) => span.props.children));
  const carta = { id: 'termotech', title: 'Palavra', description: '', image: '', xp: 10, status: 'AVAILABLE', tag: 'Palavras', gameType: 'palavra' };
  assert.deepEqual(selos({ ...carta, nivel: { nivel: 2, nome: 'Médio' } }), ['Nível 2 · Médio', 'Não usa ficha']);
  assert.deepEqual(selos({ ...carta, id: 'quiz-relampago', gameType: 'quiz', nivel: { nivel: 1 } }), ['Nível 1 · Fácil']);
  assert.deepEqual(selos({ ...carta, id: 'quiz-relampago', gameType: 'quiz' }), []);
  assert.deepEqual(selos({ ...carta, status: 'SOON', nivel: { nivel: 3 } }), ['Em breve']);
});
