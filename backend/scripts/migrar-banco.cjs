#!/usr/bin/env node
/**
 * Copia o banco inteiro (schema + dados) de um MySQL de ORIGEM para um banco de
 * DESTINO vazio, compatível com MySQL (feito para sair do Aiven MySQL Free para o
 * TiDB Cloud Starter). Roteiro completo em docs/migracao-banco-tidb.md.
 *
 *   node scripts/migrar-banco.cjs previa     # contagens na origem e destino vazio?
 *   node scripts/migrar-banco.cjs copiar     # cria tabelas e copia os dados
 *   node scripts/migrar-banco.cjs conferir   # contagem + checksum por tabela
 *   node scripts/migrar-banco.cjs limpar-destino  # apaga as tabelas do destino
 *
 * Origem: DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, DB_SSL, DB_CA_CERT_BASE64.
 * Destino: TARGET_DB_HOST, TARGET_DB_PORT, TARGET_DB_USER, TARGET_DB_PASSWORD,
 * TARGET_DB_NAME, TARGET_DB_SSL (padrão true), TARGET_DB_CA_CERT_BASE64 (opcional:
 * sem ele vale a cadeia pública do sistema, que é o caso do TiDB Cloud).
 * O destino nunca herda valores da origem e nenhuma senha é impressa.
 */
'use strict';

const crypto = require('node:crypto');
const { dbConfig } = require('./backup-mysql.cjs');

const LOTE_LINHAS = 500;

function flag(valor, padrao) {
  const v = valor?.trim().toLowerCase();
  if (!v) return padrao;
  return v === 'true' || v === '1' || v === 'yes';
}

/** Configuração do destino só com TARGET_*: sem fallback para a origem. */
function targetConfig(env = process.env) {
  const v = (nome) => env[`TARGET_${nome}`]?.trim() || '';
  const caBase64 = v('DB_CA_CERT_BASE64');
  const cfg = {
    host: v('DB_HOST'),
    port: Number(v('DB_PORT') || 4000),
    user: v('DB_USER'),
    password: env.TARGET_DB_PASSWORD ?? '',
    database: v('DB_NAME'),
    ssl: flag(env.TARGET_DB_SSL, true),
    rejectUnauthorized: flag(env.TARGET_DB_SSL_REJECT_UNAUTHORIZED, true),
    ca: caBase64 ? Buffer.from(caBase64, 'base64').toString('utf8') : undefined,
  };
  if (!cfg.host || !cfg.user || !cfg.database)
    throw new Error('Configure TARGET_DB_HOST, TARGET_DB_USER, TARGET_DB_PASSWORD e TARGET_DB_NAME.');
  return cfg;
}

function mesmoBanco(origem, destino) {
  return (
    origem.host.toLowerCase() === destino.host.toLowerCase() &&
    Number(origem.port) === Number(destino.port) &&
    origem.database === destino.database
  );
}

function opcoes(cfg) {
  return {
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    ssl: cfg.ssl
      ? { rejectUnauthorized: cfg.rejectUnauthorized, servername: cfg.host, ...(cfg.ca ? { ca: cfg.ca } : {}) }
      : undefined,
    // Valores como texto dos dois lados: cópia sem conversão e checksum comparável.
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    typeCast: (field, next) => (field.type === 'JSON' ? field.string('utf8') : next()),
    timezone: 'Z',
    multipleStatements: false,
  };
}

function descrever(cfg) {
  return `${cfg.host}:${cfg.port}/${cfg.database}`;
}

/**
 * Ajusta o CREATE TABLE para o destino. No TiDB, AUTO_ID_CACHE=1 faz o
 * AUTO_INCREMENT crescer em sequência como no MySQL (sem saltos por nó).
 */
function ajustarCreateTable(ddl, destinoTidb) {
  let sql = ddl.trim().replace(/;\s*$/, '');
  if (destinoTidb) {
    // O TiDB (new collation) não tem ascii_general_ci: usuario.username vira utf8mb4
    // sem distinção de maiúsculas, o mesmo comportamento de comparação.
    sql = sql
      .replace(/CHARACTER SET ascii COLLATE ascii_general_ci/gi, 'CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci')
      .replace(/COLLATE ascii_general_ci/gi, 'COLLATE utf8mb4_general_ci')
      .replace(/CHARSET=ascii COLLATE=ascii_general_ci/gi, 'CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci')
      .replace(/CHARACTER SET ascii\b/gi, 'CHARACTER SET utf8mb4');
  }
  if (destinoTidb && !/AUTO_ID_CACHE/i.test(sql) && /AUTO_INCREMENT/i.test(sql)) sql += ' AUTO_ID_CACHE=1';
  return sql;
}

function ajustarCreateView(ddl) {
  return ddl.replace(/\sDEFINER=`[^`]*`@`[^`]*`/i, '').replace(/\sSQL SECURITY DEFINER/i, ' SQL SECURITY INVOKER');
}

async function conectar(cfg) {
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection(opcoes(cfg));
  // Mesmo fuso nas duas pontas: TIMESTAMP sai e volta como o mesmo instante.
  await conn.query("SET time_zone = '+00:00'");
  // Sem ANSI_QUOTES (o Aiven liga): SHOW CREATE TABLE sai com crases, que todo
  // MySQL/TiDB entende. Sem modos que mudam o DDL gerado.
  await conn.query("SET SESSION sql_mode = 'STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION'");
  return conn;
}

async function listarTabelas(conn) {
  const [linhas] = await conn.query('SHOW FULL TABLES');
  const tabelas = [];
  const views = [];
  for (const linha of linhas) {
    const valores = Object.values(linha);
    (valores[1] === 'VIEW' ? views : tabelas).push(String(valores[0]));
  }
  return { tabelas: tabelas.sort(), views: views.sort() };
}

async function contar(conn, tabela) {
  const [[linha]] = await conn.query(`SELECT COUNT(*) AS n FROM ${conn.escapeId(tabela)}`);
  return Number(linha.n);
}

async function chavePrimaria(conn, tabela) {
  const [linhas] = await conn.query(
    `SELECT COLUMN_NAME AS c FROM information_schema.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = 'PRIMARY'
      ORDER BY ORDINAL_POSITION`,
    [tabela],
  );
  return linhas.map((l) => String(l.c));
}

async function ehTidb(conn) {
  const [[linha]] = await conn.query('SELECT VERSION() AS v');
  return /tidb/i.test(String(linha.v));
}

/** Lê a tabela em lotes pela chave primária (keyset), sem OFFSET crescente. */
async function* lerEmLotes(conn, tabela, pk, tamanho = LOTE_LINHAS) {
  const t = conn.escapeId(tabela);
  if (pk.length === 0) {
    // Sem chave primária: ordena por todas as colunas (tabelas pequenas de ligação).
    let offset = 0;
    for (;;) {
      const [linhas] = await conn.query(`SELECT * FROM ${t} ORDER BY 1 LIMIT ? OFFSET ?`, [tamanho, offset]);
      if (linhas.length === 0) return;
      yield linhas;
      offset += linhas.length;
    }
  }
  const colunas = pk.map((c) => conn.escapeId(c)).join(', ');
  let ultimo = null;
  for (;;) {
    const onde = ultimo ? `WHERE (${colunas}) > (${pk.map(() => '?').join(', ')})` : '';
    const [linhas] = await conn.query(
      `SELECT * FROM ${t} ${onde} ORDER BY ${colunas} LIMIT ?`,
      [...(ultimo ?? []), tamanho],
    );
    if (linhas.length === 0) return;
    yield linhas;
    const fim = linhas[linhas.length - 1];
    ultimo = pk.map((c) => fim[c]);
  }
}

async function inserirLote(conn, tabela, linhas) {
  const colunas = Object.keys(linhas[0]);
  const valores = linhas.map((l) => colunas.map((c) => l[c]));
  await conn.query(
    `INSERT INTO ${conn.escapeId(tabela)} (${colunas.map((c) => conn.escapeId(c)).join(', ')}) VALUES ?`,
    [valores],
  );
}

/** JSON com chaves ordenadas: o TiDB e o MySQL guardam as chaves em ordens diferentes. */
function jsonCanonico(valor) {
  if (Array.isArray(valor)) return `[${valor.map(jsonCanonico).join(',')}]`;
  if (valor && typeof valor === 'object')
    return `{${Object.keys(valor)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${jsonCanonico(valor[k])}`)
      .join(',')}}`;
  return JSON.stringify(valor);
}

function normalizar(valor, json) {
  if (valor === null || valor === undefined) return null;
  if (json) {
    try {
      return jsonCanonico(JSON.parse(String(valor)));
    } catch {
      return String(valor);
    }
  }
  return Buffer.isBuffer(valor) ? valor.toString('hex') : String(valor);
}

async function colunasJson(conn, tabela) {
  const [linhas] = await conn.query(
    `SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND DATA_TYPE = 'json'`,
    [tabela],
  );
  return new Set(linhas.map((l) => String(l.c)));
}

/** Hash da tabela inteira e de cada coluna (para dizer qual coluna diverge, sem valores). */
async function checksum(conn, tabela, pk, json = new Set()) {
  const hash = crypto.createHash('sha256');
  const porColuna = new Map();
  let linhas = 0;
  for await (const lote of lerEmLotes(conn, tabela, pk, 2000)) {
    for (const linha of lote) {
      const chaves = Object.keys(linha).sort();
      const valores = chaves.map((k) => [k, normalizar(linha[k], json.has(k))]);
      hash.update(JSON.stringify(valores));
      hash.update('\n');
      for (const [k, v] of valores) {
        if (!porColuna.has(k)) porColuna.set(k, crypto.createHash('sha256'));
        porColuna.get(k).update(`${JSON.stringify(v)}\n`);
      }
      linhas += 1;
    }
  }
  const colunas = Object.fromEntries([...porColuna].map(([k, h]) => [k, h.digest('hex')]));
  return { linhas, sha256: hash.digest('hex'), colunas };
}

async function abrirPar(env) {
  const origem = dbConfig(env);
  const destino = targetConfig(env);
  if (mesmoBanco(origem, destino)) throw new Error('Origem e destino são o mesmo banco: nada a fazer.');
  const [co, cd] = [await conectar(origem), await conectar(destino)];
  return { origem, destino, co, cd };
}

async function comandoPrevia(env = process.env, log = console.log) {
  const { origem, destino, co, cd } = await abrirPar(env);
  try {
    const { tabelas, views } = await listarTabelas(co);
    let total = 0;
    log(`Origem ${descrever(origem)}: ${tabelas.length} tabelas, ${views.length} views`);
    for (const t of tabelas) {
      const n = await contar(co, t);
      total += n;
      log(`  ${t}: ${n}`);
    }
    log(`  total de linhas: ${total}`);
    const destinoTabelas = await listarTabelas(cd);
    const vazio = destinoTabelas.tabelas.length === 0 && destinoTabelas.views.length === 0;
    log(`Destino ${descrever(destino)} (${(await ehTidb(cd)) ? 'TiDB' : 'MySQL'}): ${vazio ? 'vazio, pronto' : `NÃO está vazio (${destinoTabelas.tabelas.length} tabelas)`}`);
    return { tabelas: tabelas.length, total, destinoVazio: vazio };
  } finally {
    await Promise.allSettled([co.end(), cd.end()]);
  }
}

async function comandoCopiar(env = process.env, log = console.log) {
  const { origem, destino, co, cd } = await abrirPar(env);
  try {
    const existentes = await listarTabelas(cd);
    if (existentes.tabelas.length || existentes.views.length)
      throw new Error(`O destino ${descrever(destino)} não está vazio. Use um banco novo.`);
    const tidb = await ehTidb(cd);
    const { tabelas, views } = await listarTabelas(co);
    log(`Copiando ${tabelas.length} tabelas de ${descrever(origem)} para ${descrever(destino)}${tidb ? ' (TiDB)' : ''}`);
    await cd.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const t of tabelas) {
      const [[linha]] = await co.query(`SHOW CREATE TABLE ${co.escapeId(t)}`);
      await cd.query(ajustarCreateTable(linha['Create Table'], tidb));
    }
    for (const t of tabelas) {
      const pk = await chavePrimaria(co, t);
      let n = 0;
      for await (const lote of lerEmLotes(co, t, pk)) {
        await inserirLote(cd, t, lote);
        n += lote.length;
      }
      log(`  ${t}: ${n} linhas`);
    }
    for (const v of views) {
      const [[linha]] = await co.query(`SHOW CREATE VIEW ${co.escapeId(v)}`);
      await cd.query(ajustarCreateView(linha['Create View']));
    }
    await cd.query('SET FOREIGN_KEY_CHECKS = 1');
    log('Cópia concluída. Rode "conferir" antes de trocar as variáveis do Render.');
  } finally {
    await Promise.allSettled([co.end(), cd.end()]);
  }
}

async function comandoConferir(env = process.env, log = console.log) {
  const { co, cd } = await abrirPar(env);
  try {
    const { tabelas } = await listarTabelas(co);
    const destino = new Set((await listarTabelas(cd)).tabelas);
    const divergentes = [];
    for (const t of tabelas) {
      if (!destino.has(t)) {
        divergentes.push(t);
        log(`  ${t}: FALTA no destino`);
        continue;
      }
      const pk = await chavePrimaria(co, t);
      const json = await colunasJson(co, t);
      const [a, b] = [await checksum(co, t, pk, json), await checksum(cd, t, pk, json)];
      const ok = a.linhas === b.linhas && a.sha256 === b.sha256;
      if (!ok) divergentes.push(t);
      const colunas = ok
        ? ''
        : ` (colunas: ${Object.keys(a.colunas).filter((k) => a.colunas[k] !== b.colunas[k]).join(', ') || '?'})`;
      log(`  ${t}: ${a.linhas} → ${b.linhas} ${ok ? 'ok' : 'DIVERGENTE'}${colunas}`);
    }
    log(divergentes.length ? `${divergentes.length} tabela(s) divergente(s).` : 'Tudo igual.');
    return divergentes;
  } finally {
    await Promise.allSettled([co.end(), cd.end()]);
  }
}

/** Apaga as tabelas do DESTINO (só TARGET_*), para recomeçar uma cópia que falhou. */
async function comandoLimparDestino(env = process.env, log = console.log) {
  const { destino, co, cd } = await abrirPar(env);
  try {
    const { tabelas, views } = await listarTabelas(cd);
    await cd.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const v of views) await cd.query(`DROP VIEW ${cd.escapeId(v)}`);
    for (const t of tabelas) await cd.query(`DROP TABLE ${cd.escapeId(t)}`);
    await cd.query('SET FOREIGN_KEY_CHECKS = 1');
    log(`Destino ${descrever(destino)} limpo: ${tabelas.length} tabelas e ${views.length} views apagadas.`);
  } finally {
    await Promise.allSettled([co.end(), cd.end()]);
  }
}

async function main(argv = process.argv.slice(2)) {
  const comando = argv[0];
  if (comando === 'limpar-destino') return comandoLimparDestino();
  if (comando === 'previa') return comandoPrevia();
  if (comando === 'copiar') return comandoCopiar();
  if (comando === 'conferir') {
    const divergentes = await comandoConferir();
    if (divergentes.length) process.exitCode = 1;
    return divergentes;
  }
  throw new Error('Uso: migrar-banco.cjs previa | copiar | conferir | limpar-destino');
}

module.exports = {
  targetConfig,
  mesmoBanco,
  opcoes,
  ajustarCreateTable,
  ajustarCreateView,
  lerEmLotes,
  checksum,
  jsonCanonico,
  main,
};

if (require.main === module) {
  main().catch((erro) => {
    // Só a mensagem: o erro do driver não leva senha, mas o objeto pode levar a config.
    console.error(`Falhou: ${erro.message}`);
    process.exitCode = 1;
  });
}
