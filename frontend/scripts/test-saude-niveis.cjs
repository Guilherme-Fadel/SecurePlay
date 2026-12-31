// Saúde do sistema: faixas de cor para leigos (verde, amarelo, laranja, vermelho, cinza).
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { load } = require('./helpers/react-hooks.cjs');

const n = load('src/components/admin/saude/saudeNiveis.ts', {});

test('tempo de resposta por faixa', () => {
  assert.equal(n.sinalLatencia(null).nivel, 'sem');
  assert.equal(n.sinalLatencia(300).nivel, 'bom');
  assert.equal(n.sinalLatencia(1200).nivel, 'atencao');
  assert.equal(n.sinalLatencia(2400).nivel, 'alerta');
  assert.equal(n.sinalLatencia(3200).nivel, 'critico');
});

test('falhas do sistema pela proporção; sem uso fica cinza', () => {
  assert.equal(n.sinalErrosServidor(0, 0).nivel, 'sem');
  assert.equal(n.sinalErrosServidor(0, 500).nivel, 'bom');
  assert.equal(n.sinalErrosServidor(1, 500).nivel, 'atencao');
  assert.equal(n.sinalErrosServidor(1, 2).frase, 'Uma falha isolada');
  assert.equal(n.sinalErrosServidor(10, 500).nivel, 'alerta');
  assert.equal(n.sinalErrosServidor(50, 500).nivel, 'critico');
});

test('banco ou Redis fora do ar é crítico', () => {
  assert.equal(n.sinalDependencias('ok', 'ok').nivel, 'bom');
  assert.equal(n.sinalDependencias('falha', 'ok').frase, 'Banco de dados fora do ar');
  assert.equal(n.sinalDependencias('ok', 'falha').nivel, 'critico');
});

test('memória frente aos 512 MB do plano', () => {
  assert.equal(n.sinalMemoria(127).nivel, 'bom');
  assert.equal(n.sinalMemoria(350).nivel, 'atencao');
  assert.equal(n.sinalMemoria(420).nivel, 'alerta');
  assert.equal(n.sinalMemoria(480).nivel, 'critico');
});

test('e-mails: cota e falhas de envio', () => {
  assert.equal(n.sinalEmails(0, 95, 0).nivel, 'bom');
  assert.equal(n.sinalEmails(80, 95, 0).nivel, 'atencao');
  assert.equal(n.sinalEmails(95, 95, 0).nivel, 'critico');
  assert.equal(n.sinalEmails(5, 95, 2).frase, 'Houve falhas de envio');
});

test('agendador: falha, atraso e desligado', () => {
  const agora = Date.parse('2026-12-08T12:00:00Z');
  const base = { habilitado: true, intervaloMinutos: 60, jobsOk: [true] };
  assert.equal(n.sinalAgendador({ ...base, ultimaRodada: '2026-12-08T11:30:00Z' }, agora).nivel, 'bom');
  assert.equal(n.sinalAgendador({ ...base, ultimaRodada: '2026-12-08T08:00:00Z' }, agora).nivel, 'atencao');
  assert.equal(n.sinalAgendador({ ...base, ultimaRodada: '2026-12-07T12:00:00Z' }, agora).nivel, 'critico');
  assert.equal(n.sinalAgendador({ ...base, jobsOk: [false], ultimaRodada: '2026-12-08T11:30:00Z' }, agora).nivel, 'critico');
  assert.equal(n.sinalAgendador({ ...base, habilitado: false, ultimaRodada: null }, agora).nivel, 'sem');
});

test('rota: a pior entre tempo e falhas', () => {
  assert.equal(JSON.stringify(n.sinalRota({ requisicoes: 100, erros5xx: 0, p50: 100, p95: 200 })), JSON.stringify({ nivel: 'bom', frase: 'Rápida e sem falhas' }));
  assert.equal(n.sinalRota({ requisicoes: 100, erros5xx: 0, p50: 3200, p95: 3500 }).frase, 'Muito lento');
  assert.equal(n.sinalRota({ requisicoes: 100, erros5xx: 20, p50: 100, p95: 200 }).frase, 'Muitas falhas');
});

test('rota com poucas requisições: uma resposta lenta não condena, várias sim', () => {
  assert.equal(n.sinalRota({ requisicoes: 5, erros5xx: 0, p50: 400, p95: 6400 }).nivel, 'bom');
  assert.equal(n.sinalRota({ requisicoes: 5, erros5xx: 0, p50: 3200, p95: 6400 }).frase, 'Muito lento');
  assert.equal(n.sinalRota({ requisicoes: 20, erros5xx: 0, p50: 400, p95: 6400 }).frase, 'Rápida, às vezes demora');
  assert.equal(n.sinalTempoDaRota({ requisicoes: 131, p50: 249, p95: 3200 }).nivel, 'atencao');
  assert.equal(n.sinalTempoDaRota({ requisicoes: 131, p50: 1700, p95: 3200 }).nivel, 'alerta');
});

test('banco ou Redis demorando pede atenção', () => {
  assert.equal(n.sinalDependencias('ok', 'ok', { database: 3, redis: 180 }).frase, 'Redis demorando para responder');
  assert.equal(n.sinalDependencias('ok', 'ok', { database: 4, redis: 79 }).nivel, 'bom');
  assert.equal(n.sinalDependencias('ok', 'ok', { database: null, redis: null }).nivel, 'bom');
});

test('pior ignora "sem dados" e erros recentes contam só 24 h', () => {
  assert.equal(n.pior('sem', 'bom', 'atencao'), 'atencao');
  assert.equal(n.pior('sem', 'sem'), 'sem');
  const agora = Date.parse('2026-12-08T12:00:00Z');
  assert.equal(n.sinalErrosRecentes(['2026-12-01T12:00:00Z'], agora).nivel, 'bom');
  assert.equal(n.sinalErrosRecentes(['2026-12-08T11:00:00Z', '2026-12-08T10:00:00Z'], agora).frase, '2 falhas nas últimas 24 h');
});

test('tempo em segundos, sem sigla nem milissegundos', () => {
  assert.equal(n.formatarTempo(null), '—');
  assert.equal(n.formatarTempo(2), '0,01 s');
  assert.equal(n.formatarTempo(249), '0,25 s');
  assert.equal(n.formatarTempo(999), '1 s');
  assert.equal(n.formatarTempo(3200), '3,2 s');
});

test('caso real de 31/12: poucas rotas lentas não pintam o sistema todo', () => {
  const rota = (nome, requisicoes, p50, p95) => ({ rota: nome, requisicoes, erros5xx: 0, p50, p95 });
  const rotas = [rota('GET /notification/buscar', 46, 146, 2000), rota('PATCH /progress', 25, 250, 400), rota('GET /saude', 21, 367, 800),
    rota('GET /dashboard/ranking', 8, 1000, 5994), rota('GET /auth/me', 7, 200, 731), rota('GET /achievements', 2, 2500, 2590), rota('GET /arcade/games', 2, 2000, 4492)];
  assert.equal(n.sinalTempoGeral({ requisicoes: 190, p50: 240, p95: 2780 }, rotas).nivel, 'bom');
  assert.equal(JSON.stringify(n.rotasLentas(rotas).map((r) => r.rota)), JSON.stringify(['GET /dashboard/ranking', 'GET /notification/buscar']));
  assert.equal(n.sinalRota(rotas[5]).frase, 'Pouco uso para avaliar');
  assert.equal(n.sinalRota({ ...rotas[5], erros5xx: 1 }).nivel, 'atencao');
});

test('lentidão geral continua aparecendo', () => {
  assert.equal(n.sinalTempoGeral({ requisicoes: 100, p50: 3500, p95: 6000 }, []).nivel, 'critico');
  assert.equal(n.sinalTempoGeral({ requisicoes: 100, p50: 300, p95: 4000 }, [{ requisicoes: 30, p50: 2000, p95: 4000 }]).nivel, 'atencao');
});
