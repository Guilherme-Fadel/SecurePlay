'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('./migrar-banco.cjs');

const base = {
  TARGET_DB_HOST: 'gateway01.us-east-1.prod.aws.tidbcloud.com',
  TARGET_DB_USER: 'abc.root',
  TARGET_DB_PASSWORD: 'segredo',
  TARGET_DB_NAME: 'secureplay',
};

test('destino só usa TARGET_* e não herda a origem', () => {
  assert.throws(() => m.targetConfig({ DB_HOST: 'aiven', DB_USER: 'u', DB_NAME: 'x' }), /TARGET_DB_HOST/);
  const cfg = m.targetConfig(base);
  assert.equal(cfg.port, 4000);
  assert.equal(cfg.ssl, true);
  assert.equal(cfg.rejectUnauthorized, true);
  assert.equal(cfg.ca, undefined);
});

test('TLS verifica o certificado com o nome do host', () => {
  const o = m.opcoes(m.targetConfig(base));
  assert.equal(o.ssl.rejectUnauthorized, true);
  assert.equal(o.ssl.servername, base.TARGET_DB_HOST);
  assert.equal(o.multipleStatements, false);
});

test('recusa origem e destino iguais', () => {
  const a = { host: 'H', port: 3306, database: 'db' };
  assert.equal(m.mesmoBanco(a, { host: 'h', port: '3306', database: 'db' }), true);
  assert.equal(m.mesmoBanco(a, { host: 'h', port: 4000, database: 'db' }), false);
});

test('AUTO_ID_CACHE=1 só no TiDB e só com AUTO_INCREMENT', () => {
  const ddl = 'CREATE TABLE `t` (`id` int NOT NULL AUTO_INCREMENT, PRIMARY KEY (`id`)) ENGINE=InnoDB AUTO_INCREMENT=42;';
  assert.match(m.ajustarCreateTable(ddl, true), /AUTO_INCREMENT=42 AUTO_ID_CACHE=1$/);
  assert.doesNotMatch(m.ajustarCreateTable(ddl, false), /AUTO_ID_CACHE/);
  assert.doesNotMatch(m.ajustarCreateTable('CREATE TABLE `x` (`a` int)', true), /AUTO_ID_CACHE/);
});

test('view sem DEFINER', () => {
  const v = m.ajustarCreateView('CREATE ALGORITHM=UNDEFINED DEFINER=`avnadmin`@`%` SQL SECURITY DEFINER VIEW `v` AS select 1');
  assert.doesNotMatch(v, /DEFINER=/);
  assert.match(v, /SQL SECURITY INVOKER/);
});

function connFake(linhas) {
  return {
    escapeId: (n) => '`' + n + '`',
    query: async (sql, params) => {
      const limite = params[params.length - 1];
      const depois = params.length > 1 ? params[0] : null;
      const resto = linhas.filter((l) => depois === null || l.id > depois).slice(0, limite);
      return [resto];
    },
  };
}

test('lê em lotes pela chave primária sem repetir nem pular', async () => {
  const linhas = Array.from({ length: 1203 }, (_, i) => ({ id: i + 1 }));
  const vistos = [];
  for await (const lote of m.lerEmLotes(connFake(linhas), 't', ['id'], 500)) vistos.push(...lote.map((l) => l.id));
  assert.equal(vistos.length, 1203);
  assert.equal(new Set(vistos).size, 1203);
});

test('checksum muda quando um valor muda', async () => {
  const a = await m.checksum(connFake([{ id: 1, n: 'a' }]), 't', ['id']);
  const b = await m.checksum(connFake([{ id: 1, n: 'b' }]), 't', ['id']);
  assert.equal(a.linhas, 1);
  assert.notEqual(a.sha256, b.sha256);
});

test('ascii_general_ci vira utf8mb4_general_ci só no TiDB', () => {
  const ddl = "CREATE TABLE `usuario` (`username` varchar(24) CHARACTER SET ascii COLLATE ascii_general_ci DEFAULT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci";
  const tidb = m.ajustarCreateTable(ddl, true);
  assert.doesNotMatch(tidb, /ascii/);
  assert.match(tidb, /varchar\(24\) CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci/);
  assert.match(m.ajustarCreateTable(ddl, false), /ascii_general_ci/);
});

test('JSON igual com chaves em outra ordem dá o mesmo checksum', async () => {
  const json = new Set(['d']);
  const a = await m.checksum(connFake([{ id: 1, d: '{"b": 1, "a": {"y": 2, "x": [1, {"q": 1, "p": 2}]}}' }]), 't', ['id'], json);
  const b = await m.checksum(connFake([{ id: 1, d: '{"a":{"x":[1,{"p":2,"q":1}],"y":2},"b":1}' }]), 't', ['id'], json);
  assert.equal(a.sha256, b.sha256);
  const c = await m.checksum(connFake([{ id: 1, d: '{"a":{"x":[1,{"p":2,"q":9}],"y":2},"b":1}' }]), 't', ['id'], json);
  assert.notEqual(a.sha256, c.sha256);
  assert.notEqual(a.colunas.d, c.colunas.d);
  assert.equal(a.colunas.id, c.colunas.id);
});
