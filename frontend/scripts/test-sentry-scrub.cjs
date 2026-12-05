const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { load } = require('./helpers/react-hooks.cjs');

const m = load('src/lib/sentryScrub.ts', {});
const plain = (value) => JSON.parse(JSON.stringify(value));

test('cópia do frontend igual à do backend (fora o comentário de cabeçalho)', () => {
  const corpo = (file) => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8').replace(/^\/\*\*[\s\S]*?\*\/\s*/, '');
  assert.equal(corpo('frontend/src/lib/sentryScrub.ts'), corpo('backend/src/observability/sentry-scrub.ts'));
});

test('erros 4xx e de rede do axios são descartados; 5xx seguem', () => {
  const evento = { exception: { values: [{ type: 'AxiosError', value: 'Request failed with status code 404' }] } };
  assert.equal(m.scrubEvent(evento, { originalException: { isAxiosError: true, response: { status: 404 } } }), null);
  assert.equal(m.scrubEvent(evento, { originalException: { isAxiosError: true } }), null);
  assert.notEqual(m.scrubEvent(evento, { originalException: { isAxiosError: true, response: { status: 500 } } }), null);
  assert.notEqual(m.scrubEvent(evento, { originalException: new TypeError('x is undefined') }), null);
});

test('evento do navegador sai só com rota sem query, id do usuário e mensagens limpas', () => {
  const limpo = plain(m.scrubEvent({
    message: 'falhou para ana@escola.com',
    request: {
      url: 'https://secureplaybr.com/confirmar-email?token=abc123&email=ana@escola.com',
      headers: { 'User-Agent': 'x', Referer: 'https://secureplaybr.com/admin?busca=Ana' },
    },
    user: { id: 12, ip_address: '{{auto}}', email: 'ana@escola.com' },
    exception: { values: [{ type: 'Error', value: 'Aluno "Ana Souza" (CPF 123.456.789-09) não encontrado' }] },
    breadcrumbs: [
      { category: 'ui.click', message: 'button[aria-label="Excluir Ana"]' },
      { category: 'console', message: 'ana@escola.com' },
      { category: 'navigation', data: { from: '/cadastro?convite=XYZ', to: '/cadastro/Zx9_aB3cD4eF5gH6iJ7kL8mN9oP0' } },
      { category: 'xhr', data: { url: '/api/admin/usuarios?busca=ana', method: 'GET', status_code: 500 } },
    ],
  }));
  assert.deepEqual(limpo.request, { url: 'https://secureplaybr.com/confirmar-email' });
  assert.deepEqual(limpo.user, { id: '12' });
  assert.deepEqual(limpo.breadcrumbs, [
    { category: 'navigation', data: { from: '/cadastro', to: '/cadastro/:token' } },
    { category: 'xhr', data: { url: '/api/admin/usuarios', method: 'GET', status_code: 500 } },
  ]);
  assert.doesNotMatch(JSON.stringify(limpo), /ana@|Ana|123\.456|abc123|User-Agent|auto/);
});

test('contexts só com ids, op e status do trace; tags só as permitidas', () => {
  const limpo = plain(m.scrubEvent({
    contexts: {
      trace: { trace_id: 'a1', span_id: 'b2', op: 'pageload', status: 'ok', data: { url: '/x?nome=Ana' } },
      browser: { name: 'Chrome' },
      aluno: { nome: 'Ana' },
    },
    tags: { request_id: 'req-1', url: '/cadastro?convite=XYZ', nome: 'Ana' },
  }));
  assert.deepEqual(limpo.contexts, { trace: { trace_id: 'a1', span_id: 'b2', op: 'pageload', status: 'ok' } });
  assert.deepEqual(limpo.tags, { request_id: 'req-1' });
});

test('sampleRate limita a taxa entre 0 e 1', () => {
  assert.equal(m.sampleRate(undefined), 0);
  assert.equal(m.sampleRate('0.1'), 0.1);
  assert.equal(m.sampleRate('2'), 1);
  assert.equal(m.sampleRate('x', 0.05), 0.05);
});
