#!/usr/bin/env node
// Backup lógico do MySQL (Aiven) em .sql.gz criptografado com AES-256-GCM.
//
//   npm run db:backup                      gera backups/<arquivo>.sql.gz.enc + .manifest.json
//   npm run db:backup-restore-test [arq]   restaura num schema temporário e confere tabelas/linhas
//   node --env-file=.env scripts/backup-mysql.cjs decrypt <arq.sql.gz.enc> <saida.sql.gz>
//   node scripts/backup-mysql.cjs gen-key  gera uma BACKUP_ENCRYPTION_KEY nova
//
// O dump nunca toca o disco em texto claro: mysqldump/mysql2 -> gzip -> AES-256-GCM -> arquivo.
// O manifesto é assinado com HMAC-SHA256 (chave derivada por HKDF da BACKUP_ENCRYPTION_KEY)
// e, antes de restaurar, manifesto, SHA-256 e tag GCM (passada completa sem saída) são conferidos.
// Procedimento completo, variáveis e restauração: docs/backup-e-monitoramento.md.
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { pipeline } = require('node:stream/promises');
const { Transform, PassThrough, Writable } = require('node:stream');
const { StringDecoder } = require('node:string_decoder');

// ---------------------------------------------------------------------------
// Criptografia: MAGIC | IV (12) | ciphertext | tag GCM (16)
// ---------------------------------------------------------------------------

const MAGIC = Buffer.from('SPBKP1\n', 'latin1');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + IV_BYTES;

/** Chave de 32 bytes em hex (64 caracteres) ou base64. */
function parseKey(raw) {
  const valor = (raw || '').trim();
  if (!valor) throw new Error('BACKUP_ENCRYPTION_KEY não configurada (gere com: node scripts/backup-mysql.cjs gen-key).');
  const chave = /^[0-9a-f]{64}$/i.test(valor) ? Buffer.from(valor, 'hex') : Buffer.from(valor, 'base64');
  if (chave.length !== 32) throw new Error('BACKUP_ENCRYPTION_KEY deve ter 32 bytes (64 caracteres hex ou base64 de 32 bytes).');
  return chave;
}

function createEncryptStream(key) {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  let cabecalhoEnviado = false;
  return new Transform({
    transform(chunk, _enc, done) {
      if (!cabecalhoEnviado) {
        this.push(Buffer.concat([MAGIC, iv]));
        cabecalhoEnviado = true;
      }
      done(null, cipher.update(chunk));
    },
    flush(done) {
      if (!cabecalhoEnviado) this.push(Buffer.concat([MAGIC, iv]));
      this.push(cipher.final());
      done(null, cipher.getAuthTag());
    },
  });
}

/**
 * Stream do conteúdo decifrado. A tag GCM é conferida no fim: se o arquivo foi
 * alterado ou a chave está errada, o stream termina com erro (e quem consome
 * deve descartar o que já recebeu).
 */
function createDecryptStream(file, key) {
  const { size } = fs.statSync(file);
  if (size < HEADER_BYTES + TAG_BYTES) throw new Error(`Arquivo de backup inválido: ${file}`);
  const fd = fs.openSync(file, 'r');
  try {
    const header = Buffer.alloc(HEADER_BYTES);
    fs.readSync(fd, header, 0, HEADER_BYTES, 0);
    if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error(`Arquivo não é um backup SecurePlay: ${file}`);
    const tag = Buffer.alloc(TAG_BYTES);
    fs.readSync(fd, tag, 0, TAG_BYTES, size - TAG_BYTES);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, header.subarray(MAGIC.length));
    decipher.setAuthTag(tag);
    const corpo = size - TAG_BYTES - HEADER_BYTES;
    const origem = corpo > 0
      ? fs.createReadStream(file, { start: HEADER_BYTES, end: size - TAG_BYTES - 1 })
      : (() => { const vazio = new PassThrough(); vazio.end(); return vazio; })();
    const saida = new PassThrough();
    pipeline(origem, decipher, saida).catch((erro) => {
      saida.destroy(new Error(`Falha ao decifrar o backup (chave errada ou arquivo alterado): ${erro.message}`));
    });
    return saida;
  } finally {
    fs.closeSync(fd);
  }
}

/** SQL em claro (decifra + gunzip); qualquer falha, inclusive a da tag GCM, chega ao consumidor. */
function openPlainSql(file, key) {
  const saida = new PassThrough();
  pipeline(createDecryptStream(file, key), zlib.createGunzip(), saida).catch((erro) => saida.destroy(erro));
  return saida;
}

/**
 * Confere a tag GCM do arquivo inteiro sem gravar nada: decifra para lugar nenhum.
 * O restore só começa depois desta passada, para nenhum SQL não autenticado chegar
 * ao banco (o stream de restauração só descobre a tag no fim).
 */
async function verifyEncryptedFile(file, key) {
  try {
    await pipeline(
      createDecryptStream(file, key),
      new Writable({ write(_chunk, _enc, done) { done(); } }),
    );
  } catch (erro) {
    if (/^Falha ao decifrar/.test(erro.message)) throw erro;
    throw new Error(`Falha ao decifrar o backup (chave errada ou arquivo alterado): ${erro.message}`);
  }
}

// ---------------------------------------------------------------------------
// Manifesto assinado: HMAC-SHA256 com chave derivada (HKDF) da BACKUP_ENCRYPTION_KEY
// ---------------------------------------------------------------------------

const MANIFEST_HKDF_INFO = 'secureplay-backup/manifest-hmac/v1';

function manifestKey(key) {
  return Buffer.from(crypto.hkdfSync('sha256', key, Buffer.alloc(0), MANIFEST_HKDF_INFO, 32));
}

/** JSON com chaves ordenadas: a assinatura não depende da ordem dos campos. */
function canonicalJson(valor) {
  if (Array.isArray(valor)) return `[${valor.map(canonicalJson).join(',')}]`;
  if (valor && typeof valor === 'object') {
    return `{${Object.keys(valor).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(valor[k])}`).join(',')}}`;
  }
  return JSON.stringify(valor);
}

function manifestHmac(manifesto, key) {
  const { hmac: _ignorado, ...corpo } = manifesto;
  return crypto.createHmac('sha256', manifestKey(key)).update(canonicalJson(corpo)).digest('hex');
}

function signManifest(manifesto, key) {
  return { ...manifesto, hmac: manifestHmac(manifesto, key) };
}

/** Recusa manifesto sem assinatura, alterado ou de outra chave, antes de qualquer restore. */
function verifyManifest(manifesto, key) {
  if (!manifesto || typeof manifesto.hmac !== 'string' || !/^[0-9a-f]{64}$/.test(manifesto.hmac))
    throw new Error('Manifesto sem assinatura HMAC: não é possível confiar nele.');
  const esperado = Buffer.from(manifestHmac(manifesto, key), 'hex');
  if (!crypto.timingSafeEqual(esperado, Buffer.from(manifesto.hmac, 'hex')))
    throw new Error('Assinatura do manifesto não confere (manifesto alterado ou chave errada).');
  return manifesto;
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file).on('error', reject).on('data', (c) => hash.update(c)).on('end', () => resolve(hash.digest('hex')));
  });
}

// ---------------------------------------------------------------------------
// Configuração (mesmas variáveis da API)
// ---------------------------------------------------------------------------

function envFlag(env, name, fallback) {
  const value = env[name]?.trim().toLowerCase();
  if (!value) return fallback;
  return value === 'true' || value === '1' || value === 'yes';
}

/** prefixo RESTORE_ permite restaurar o teste em outro servidor (ex.: MySQL local). */
function dbConfig(env = process.env, prefixo = '') {
  const v = (nome) => (prefixo && env[`${prefixo}${nome}`]?.trim()) || env[nome]?.trim() || '';
  const ssl = envFlag(env, `${prefixo}DB_SSL`, envFlag(env, 'DB_SSL', env.NODE_ENV === 'production'));
  const caBase64 = v('DB_CA_CERT_BASE64');
  const cfg = {
    host: v('DB_HOST') || 'localhost',
    port: Number(v('DB_PORT') || 3306),
    user: v('DB_USER'),
    password: (prefixo && env[`${prefixo}DB_PASSWORD`]) || env.DB_PASSWORD || '',
    database: v('DB_NAME'),
    ssl,
    rejectUnauthorized: envFlag(env, 'DB_SSL_REJECT_UNAUTHORIZED', true),
    ca: caBase64 ? Buffer.from(caBase64, 'base64').toString('utf8') : undefined,
  };
  if (!cfg.user || !cfg.database) throw new Error('Configure DB_HOST, DB_PORT, DB_USER, DB_PASSWORD e DB_NAME.');
  return cfg;
}

function mysql2Options(cfg, extra = {}) {
  return {
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    ssl: cfg.ssl ? { rejectUnauthorized: cfg.rejectUnauthorized, ...(cfg.ca ? { ca: cfg.ca } : {}) } : undefined,
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    // JSON sai como texto para voltar idêntico no INSERT.
    typeCast: (field, next) => (field.type === 'JSON' ? field.string('utf8') : next()),
    ...extra,
  };
}

/** Arquivo de opções temporário (0600) para mysqldump/mysql: senha fora da linha de comando. */
function writeClientDefaults(cfg) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-backup-'));
  const quote = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const linhas = ['[client]', `host=${quote(cfg.host)}`, `port=${cfg.port}`, `user=${quote(cfg.user)}`, `password=${quote(cfg.password)}`];
  if (cfg.ssl) {
    if (cfg.ca) {
      const caFile = path.join(dir, 'ca.pem');
      fs.writeFileSync(caFile, cfg.ca, { mode: 0o600 });
      linhas.push(`ssl-mode=${cfg.rejectUnauthorized ? 'VERIFY_CA' : 'REQUIRED'}`, `ssl-ca=${quote(caFile)}`);
    } else {
      linhas.push('ssl-mode=REQUIRED');
    }
  }
  const file = path.join(dir, 'client.cnf');
  fs.writeFileSync(file, `${linhas.join('\n')}\n`, { mode: 0o600 });
  return { file, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

/** Cliente MySQL 8+ oficial no PATH (o do MariaDB tem flags e saída diferentes). */
function mysqlClientAvailable(bin) {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
  if (r.error || r.status !== 0) return false;
  const versao = `${r.stdout}${r.stderr}`;
  return !/mariadb/i.test(versao) && /\b(?:Ver|Distrib)\s+([89]|\d{2})\./.test(versao);
}

function escolherMetodo(env, bin) {
  const pedido = (env.BACKUP_METHOD || 'auto').trim().toLowerCase();
  if (pedido === 'mysql2') return 'mysql2';
  const disponivel = mysqlClientAvailable(bin);
  if (pedido === 'mysqldump' && !disponivel) throw new Error(`BACKUP_METHOD=mysqldump, mas ${bin} (MySQL 8+) não foi encontrado.`);
  return disponivel ? bin : 'mysql2';
}

// ---------------------------------------------------------------------------
// Dump via mysql2 (sem mysqldump instalado)
// ---------------------------------------------------------------------------

const MAX_ROWS_PER_INSERT = 500;
const MAX_BYTES_PER_INSERT = 1024 * 1024;

async function writeOut(out, texto) {
  if (!out.write(texto)) await once(out, 'drain');
}

/**
 * `db` precisa de: meta(sql, params) -> Promise<rows> e rows(sql) -> AsyncIterable<row>.
 * Tudo dentro de uma transação com snapshot consistente (aberta por quem chama).
 */
async function dumpWithMysql2(db, schema, out, { escape, escapeId }, agora = new Date()) {
  const tabelas = {};
  await writeOut(out, [
    `-- SecurePlay backup lógico (mysql2) de ${schema} em ${agora.toISOString()}`,
    'SET NAMES utf8mb4;',
    "SET time_zone = '+00:00';",
    'SET FOREIGN_KEY_CHECKS = 0;',
    'SET UNIQUE_CHECKS = 0;',
    "SET SQL_MODE = 'NO_AUTO_VALUE_ON_ZERO';",
    '',
  ].join('\n'));

  const lista = await db.meta(
    'SELECT TABLE_NAME AS name, TABLE_TYPE AS type FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME',
    [schema],
  );
  const views = [];
  for (const { name, type } of lista) {
    if (type !== 'BASE TABLE') { views.push(name); continue; }
    const [criacao] = await db.meta(`SHOW CREATE TABLE ${escapeId(name)}`);
    await writeOut(out, `\nDROP TABLE IF EXISTS ${escapeId(name)};\n${criacao['Create Table']};\n`);

    const colunas = (await db.meta(
      "SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND EXTRA NOT LIKE '%GENERATED%' ORDER BY ORDINAL_POSITION",
      [schema, name],
    )).map((c) => c.name);
    const listaColunas = colunas.map((c) => escapeId(c)).join(', ');
    const prefixo = `INSERT INTO ${escapeId(name)} (${listaColunas}) VALUES\n`;

    let total = 0;
    let lote = [];
    let bytes = 0;
    const descarregar = async () => {
      if (!lote.length) return;
      await writeOut(out, `${prefixo}${lote.join(',\n')};\n`);
      lote = [];
      bytes = 0;
    };
    for await (const row of db.rows(`SELECT ${listaColunas} FROM ${escapeId(name)}`)) {
      const valores = `(${colunas.map((c) => escape(row[c])).join(', ')})`;
      lote.push(valores);
      bytes += valores.length;
      total += 1;
      if (lote.length >= MAX_ROWS_PER_INSERT || bytes >= MAX_BYTES_PER_INSERT) await descarregar();
    }
    await descarregar();
    tabelas[name] = total;
  }

  for (const name of views) {
    const [criacao] = await db.meta(`SHOW CREATE VIEW ${escapeId(name)}`);
    // Sem DEFINER e sem o nome do schema de origem, para restaurar em outro schema.
    const sql = criacao['Create View']
      .replace(/DEFINER=`[^`]*`@`[^`]*`\s*/, '')
      .split(`${escapeId(schema)}.`).join('');
    await writeOut(out, `\nDROP VIEW IF EXISTS ${escapeId(name)};\n${sql};\n`);
  }

  await writeOut(out, '\nSET FOREIGN_KEY_CHECKS = 1;\nSET UNIQUE_CHECKS = 1;\n');
  return { tabelas, views };
}

async function openMysql2Dump(cfg) {
  const mysql = require('mysql2');
  const conn = mysql.createConnection(mysql2Options(cfg, { database: cfg.database }));
  const p = conn.promise();
  await p.query("SET SESSION time_zone = '+00:00'");
  await p.query('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  // O TiDB não aceita ", READ ONLY" junto do snapshot; lá o snapshot sozinho já é consistente.
  await p.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY').catch(async (erro) => {
    if (erro.code !== 'ER_PARSE_ERROR') throw erro;
    await p.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');
  });
  return {
    db: {
      meta: async (sql, params) => (await p.query(sql, params))[0],
      rows: (sql) => conn.query(sql).stream({ highWaterMark: 200 }),
    },
    escape: mysql.escape,
    escapeId: mysql.escapeId,
    close: async () => { await p.query('COMMIT').catch(() => {}); await p.end(); },
  };
}

// ---------------------------------------------------------------------------
// Dump via mysqldump (preferido quando o cliente MySQL 8+ existe)
// ---------------------------------------------------------------------------

/**
 * Repassa a saída do mysqldump sem alterar e conta as linhas por tabela. Com
 * --skip-extended-insert cada linha do banco vira exatamente uma linha
 * `INSERT INTO \`t\` VALUES (...);` (quebras de linha nos dados saem como \n).
 */
function createInsertCounter(tabelas) {
  const decoder = new StringDecoder('utf8');
  let inicioDeLinha = '';
  let lendoInicio = true;
  const PREFIXO = /^INSERT INTO `((?:[^`]|``)+)` VALUES /;
  const registrar = (linha) => {
    const m = PREFIXO.exec(linha);
    if (m) {
      const nome = m[1].replace(/``/g, '`');
      tabelas[nome] = (tabelas[nome] || 0) + 1;
    }
  };
  const processar = (texto) => {
    let pos = 0;
    while (pos < texto.length) {
      const nl = texto.indexOf('\n', pos);
      const fim = nl === -1 ? texto.length : nl;
      if (lendoInicio) {
        inicioDeLinha += texto.slice(pos, Math.min(fim, pos + 512 - inicioDeLinha.length));
        if (inicioDeLinha.length >= 512) lendoInicio = false;
      }
      if (nl === -1) break;
      registrar(inicioDeLinha);
      inicioDeLinha = '';
      lendoInicio = true;
      pos = nl + 1;
    }
  };
  return new Transform({
    transform(chunk, _enc, done) {
      processar(decoder.write(chunk));
      done(null, chunk);
    },
    flush(done) {
      processar(decoder.end());
      if (inicioDeLinha) registrar(inicioDeLinha);
      done();
    },
  });
}

function mysqldumpArgs(defaultsFile, database) {
  return [
    `--defaults-extra-file=${defaultsFile}`,
    '--single-transaction',
    '--quick',
    '--skip-lock-tables',
    '--skip-add-locks',
    '--no-tablespaces',
    '--set-gtid-purged=OFF',
    '--skip-extended-insert',
    '--hex-blob',
    '--routines',
    '--triggers',
    '--default-character-set=utf8mb4',
    database,
  ];
}

async function dumpWithMysqldump(cfg, out) {
  const defaults = writeClientDefaults(cfg);
  const tabelas = {};
  try {
    const filho = spawn('mysqldump', mysqldumpArgs(defaults.file, cfg.database), { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    filho.stderr.on('data', (c) => { stderr = (stderr + c).slice(-4000); });
    const saiu = new Promise((resolve) => filho.on('close', resolve));
    await pipeline(filho.stdout, createInsertCounter(tabelas), out, { end: false });
    const codigo = await saiu;
    if (codigo !== 0) throw new Error(`mysqldump terminou com código ${codigo}: ${stderr.trim()}`);
    // mysqldump não lista tabelas vazias em INSERTs: completa com 0.
    const mysql = require('mysql2/promise');
    const conn = await mysql.createConnection(mysql2Options(cfg));
    try {
      const [rows] = await conn.query(
        "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'",
        [cfg.database],
      );
      for (const { name } of rows) tabelas[name] = tabelas[name] || 0;
    } finally {
      await conn.end();
    }
    return { tabelas, views: [] };
  } finally {
    defaults.cleanup();
  }
}

// ---------------------------------------------------------------------------
// Restauração
// ---------------------------------------------------------------------------

/**
 * Divide SQL em comandos por `;` fora de strings, identificadores e comentários.
 * Suficiente para a saída deste script e do mysqldump sem DELIMITER (rotinas e
 * triggers exigem o cliente `mysql`).
 */
async function* splitSqlStatements(chunks) {
  let atual = '';
  let estado = 'normal'; // normal | aspas-simples | aspas-duplas | crase | comentario-linha | comentario-bloco
  let pendente = '';
  const decoder = new StringDecoder('utf8');

  function* processar(texto, final) {
    const s = pendente + texto;
    pendente = '';
    let i = 0;
    const limite = final ? s.length : s.length - 2;
    while (i < limite) {
      const c = s[i];
      const n = s[i + 1];
      if (estado === 'comentario-linha') {
        if (c === '\n') { estado = 'normal'; atual += c; }
        i += 1; continue;
      }
      if (estado === 'comentario-bloco') {
        atual += c;
        if (c === '*' && n === '/') { atual += n; i += 2; estado = 'normal'; continue; }
        i += 1; continue;
      }
      if (estado === 'aspas-simples' || estado === 'aspas-duplas') {
        atual += c;
        if (c === '\\') { if (n !== undefined) atual += n; i += 2; continue; }
        if ((estado === 'aspas-simples' && c === "'") || (estado === 'aspas-duplas' && c === '"')) estado = 'normal';
        i += 1; continue;
      }
      if (estado === 'crase') {
        atual += c;
        if (c === '`') estado = 'normal';
        i += 1; continue;
      }
      // normal
      if (c === '-' && n === '-' && (s[i + 2] === ' ' || s[i + 2] === '\t' || s[i + 2] === '\n' || s[i + 2] === undefined)) { estado = 'comentario-linha'; i += 2; continue; }
      if (c === '#') { estado = 'comentario-linha'; i += 1; continue; }
      if (c === '/' && n === '*') { estado = 'comentario-bloco'; atual += '/*'; i += 2; continue; }
      if (c === "'") estado = 'aspas-simples';
      else if (c === '"') estado = 'aspas-duplas';
      else if (c === '`') estado = 'crase';
      if (c === ';') {
        const comando = atual.trim();
        atual = '';
        if (comando) {
          if (/^DELIMITER\b/i.test(comando)) throw new Error('Dump com DELIMITER (rotinas/triggers): restaure com o cliente mysql.');
          yield comando;
        }
        i += 1; continue;
      }
      atual += c;
      i += 1;
    }
    pendente = s.slice(i);
  }

  for await (const chunk of chunks) yield* processar(typeof chunk === 'string' ? chunk : decoder.write(chunk), false);
  yield* processar(decoder.end(), true);
  const resto = atual.trim();
  if (resto) {
    if (/^DELIMITER\b/i.test(resto)) throw new Error('Dump com DELIMITER (rotinas/triggers): restaure com o cliente mysql.');
    yield resto;
  }
}

async function restoreWithMysql2(cfg, schema, sqlStream) {
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection(mysql2Options(cfg, { database: schema, typeCast: true }));
  try {
    for await (const comando of splitSqlStatements(sqlStream)) await conn.query(comando);
  } finally {
    await conn.end();
  }
}

async function restoreWithMysqlClient(cfg, schema, sqlStream) {
  const defaults = writeClientDefaults(cfg);
  try {
    const filho = spawn('mysql', [`--defaults-extra-file=${defaults.file}`, '--default-character-set=utf8mb4', schema], { stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    filho.stderr.on('data', (c) => { stderr = (stderr + c).slice(-4000); });
    const saiu = new Promise((resolve) => filho.on('close', resolve));
    try {
      await pipeline(sqlStream, filho.stdin);
    } catch (erro) {
      filho.kill();
      throw erro;
    }
    const codigo = await saiu;
    if (codigo !== 0) throw new Error(`mysql terminou com código ${codigo}: ${stderr.trim()}`);
  } finally {
    defaults.cleanup();
  }
}

/** Compara contagens restauradas com o manifesto. Devolve a lista de divergências. */
function compareCounts(esperado, obtido) {
  const erros = [];
  for (const [tabela, linhas] of Object.entries(esperado)) {
    if (!(tabela in obtido)) erros.push(`tabela ausente: ${tabela}`);
    else if (obtido[tabela] !== linhas) erros.push(`${tabela}: esperado ${linhas}, restaurado ${obtido[tabela]}`);
  }
  for (const tabela of Object.keys(obtido)) {
    if (!(tabela in esperado)) erros.push(`tabela inesperada: ${tabela}`);
  }
  return erros;
}

const RESTORE_SCHEMA = /_restore_test_\d{14}$/;

function restoreSchemaName(database, agora = new Date()) {
  const carimbo = agora.toISOString().replace(/\D/g, '').slice(0, 14);
  const base = database.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 64 - '_restore_test_'.length - 14);
  return `${base}_restore_test_${carimbo}`;
}

// ---------------------------------------------------------------------------
// S3 (opcional)
// ---------------------------------------------------------------------------

function s3Config(env = process.env) {
  if (envFlag(env, 'BACKUP_S3_UPLOAD', true) === false) return null;
  const bucket = env.BACKUP_S3_BUCKET?.trim() || env.S3_BUCKET_NAME?.trim();
  if (!bucket || !env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) return null;
  let prefixo = (env.BACKUP_S3_PREFIX?.trim() || 'backups/mysql/').replace(/^\/+/, '');
  if (!prefixo.startsWith('backups/')) prefixo = `backups/${prefixo}`;
  if (!prefixo.endsWith('/')) prefixo += '/';
  return {
    bucket,
    prefixo,
    region: env.AWS_REGION || 'us-east-1',
    endpoint: env.S3_ENDPOINT?.trim() || undefined,
    forcePathStyle: envFlag(env, 'S3_FORCE_PATH_STYLE', false),
  };
}

async function uploadToS3(cfg, files) {
  const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
  const client = new S3Client({
    region: cfg.region,
    endpoint: cfg.endpoint,
    forcePathStyle: cfg.forcePathStyle,
    credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY },
  });
  const chaves = [];
  for (const file of files) {
    const Key = `${cfg.prefixo}${path.basename(file)}`;
    await client.send(new PutObjectCommand({
      Bucket: cfg.bucket,
      Key,
      Body: fs.createReadStream(file),
      ContentLength: fs.statSync(file).size,
      ContentType: file.endsWith('.json') ? 'application/json' : 'application/octet-stream',
      // Sem ACL pública. SSE-S3 só na AWS (R2/compatíveis podem não aceitar o cabeçalho).
      ...(cfg.endpoint ? {} : { ServerSideEncryption: 'AES256' }),
    }));
    chaves.push(Key);
  }
  return chaves;
}

// ---------------------------------------------------------------------------
// Comandos
// ---------------------------------------------------------------------------

function backupDir(env = process.env) {
  return path.resolve(env.BACKUP_DIR?.trim() || path.join(__dirname, '..', 'backups'));
}

async function commandBackup(env = process.env) {
  const key = parseKey(env.BACKUP_ENCRYPTION_KEY);
  const cfg = dbConfig(env);
  const metodo = escolherMetodo(env, 'mysqldump');
  const dir = backupDir(env);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const agora = new Date();
  const carimbo = agora.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const nome = `secureplay-${cfg.database.replace(/[^A-Za-z0-9_-]/g, '_')}-${carimbo}.sql.gz.enc`;
  const destino = path.join(dir, nome);
  const parcial = `${destino}.partial`;

  console.log(`[backup] ${cfg.database} via ${metodo} -> ${destino}`);
  const gzip = zlib.createGzip({ level: 6 });
  const gravacao = pipeline(gzip, createEncryptStream(key), fs.createWriteStream(parcial, { mode: 0o600 }));
  let resultado;
  try {
    if (metodo === 'mysqldump') {
      resultado = await dumpWithMysqldump(cfg, gzip);
    } else {
      const sessao = await openMysql2Dump(cfg);
      try {
        resultado = await dumpWithMysql2(sessao.db, cfg.database, gzip, sessao, agora);
      } finally {
        await sessao.close();
      }
    }
    gzip.end();
    await gravacao;
    fs.renameSync(parcial, destino);
  } catch (erro) {
    gzip.destroy();
    await gravacao.catch(() => {});
    fs.rmSync(parcial, { force: true });
    throw erro;
  }

  const manifesto = signManifest({
    formato: 'secureplay-mysql-backup/1',
    arquivo: nome,
    criadoEm: agora.toISOString(),
    banco: cfg.database,
    metodo,
    cifra: 'aes-256-gcm',
    sha256: await sha256File(destino),
    bytes: fs.statSync(destino).size,
    tabelas: resultado.tabelas,
    views: resultado.views,
  }, key);
  const arquivoManifesto = `${destino}.manifest.json`;
  fs.writeFileSync(arquivoManifesto, `${JSON.stringify(manifesto, null, 2)}\n`, { mode: 0o600 });
  const linhas = Object.values(resultado.tabelas).reduce((a, b) => a + b, 0);
  console.log(`[backup] ok: ${Object.keys(resultado.tabelas).length} tabelas, ${linhas} linhas, ${manifesto.bytes} bytes`);

  const s3 = s3Config(env);
  if (s3) {
    const chaves = await uploadToS3(s3, [destino, arquivoManifesto]);
    console.log(`[backup] enviado para s3://${s3.bucket}/${chaves[0]}`);
  } else {
    console.log('[backup] upload S3 desligado (sem S3_BUCKET_NAME/AWS_* ou BACKUP_S3_UPLOAD=false).');
  }
  return { destino, manifesto };
}

function ultimoBackup(dir) {
  const arquivos = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.sql.gz.enc')).sort() : [];
  if (!arquivos.length) throw new Error(`Nenhum backup em ${dir}. Rode npm run db:backup ou informe o arquivo.`);
  return path.join(dir, arquivos[arquivos.length - 1]);
}

async function contarTabelas(cfg, schema) {
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection(mysql2Options(cfg, { typeCast: true }));
  try {
    const [rows] = await conn.query(
      "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'",
      [schema],
    );
    const contagem = {};
    for (const { name } of rows) {
      const [[{ total }]] = await conn.query(`SELECT COUNT(*) AS total FROM ${mysql.escapeId(schema)}.${mysql.escapeId(name)}`);
      contagem[name] = Number(total);
    }
    return contagem;
  } finally {
    await conn.end();
  }
}

/**
 * Tudo o que precisa passar antes de tocar no banco: manifesto assinado (HMAC), SHA-256
 * do arquivo e uma passada completa só para conferir a tag GCM.
 */
async function verifyBackup(file, manifestFile, key) {
  const manifesto = verifyManifest(JSON.parse(fs.readFileSync(manifestFile, 'utf8')), key);
  const sha = await sha256File(file);
  if (sha !== manifesto.sha256) throw new Error('SHA-256 do arquivo não confere com o manifesto.');
  try {
    await verifyEncryptedFile(file, key);
  } catch (erro) {
    throw new Error(`Backup não passou na verificação da tag GCM; nada foi restaurado. ${erro.message}`);
  }
  return manifesto;
}

async function commandRestoreTest(arquivo, env = process.env) {
  const key = parseKey(env.BACKUP_ENCRYPTION_KEY);
  const file = path.resolve(arquivo || ultimoBackup(backupDir(env)));
  const manifestFile = `${file}.manifest.json`;
  if (!fs.existsSync(manifestFile)) throw new Error(`Manifesto não encontrado: ${manifestFile}`);
  const manifesto = await verifyBackup(file, manifestFile, key);
  console.log('[restore-test] manifesto assinado, SHA-256 e tag GCM conferidos.');

  const cfg = dbConfig(env, 'RESTORE_');
  const schema = restoreSchemaName(manifesto.banco);
  if (schema === dbConfig(env).database || !RESTORE_SCHEMA.test(schema)) throw new Error('Nome de schema temporário inválido.');
  const metodo = escolherMetodo(env, 'mysql');
  const mysql = require('mysql2/promise');
  const admin = await mysql.createConnection(mysql2Options(cfg, { typeCast: true }));
  console.log(`[restore-test] ${path.basename(file)} -> ${cfg.host}/${schema} via ${metodo === 'mysql' ? 'cliente mysql' : 'mysql2'}`);
  try {
    await admin.query(`CREATE DATABASE ${mysql.escapeId(schema)} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`).catch(async (erro) => {
      if (erro.code !== 'ER_UNKNOWN_COLLATION') throw erro;
      await admin.query(`CREATE DATABASE ${mysql.escapeId(schema)} CHARACTER SET utf8mb4`);
    });
    const sql = openPlainSql(file, key);
    if (metodo === 'mysql') await restoreWithMysqlClient(cfg, schema, sql);
    else await restoreWithMysql2(cfg, schema, sql);

    const obtido = await contarTabelas(cfg, schema);
    const erros = compareCounts(manifesto.tabelas, obtido);
    const linhas = Object.values(obtido).reduce((a, b) => a + b, 0);
    if (erros.length) {
      console.error(`[restore-test] FALHOU (${erros.length} divergências):\n  ${erros.join('\n  ')}`);
      return false;
    }
    console.log(`[restore-test] ok: ${Object.keys(obtido).length} tabelas e ${linhas} linhas iguais ao manifesto.`);
    return true;
  } finally {
    if (envFlag(env, 'KEEP_RESTORE_SCHEMA', false)) {
      console.log(`[restore-test] schema mantido (KEEP_RESTORE_SCHEMA=true): ${schema}`);
    } else if (RESTORE_SCHEMA.test(schema)) {
      await admin.query(`DROP DATABASE IF EXISTS ${mysql.escapeId(schema)}`);
      console.log(`[restore-test] schema temporário removido: ${schema}`);
    }
    await admin.end();
  }
}

/** Decifra para um .sql.gz; se a verificação da tag falhar, o arquivo de saída é apagado. */
async function commandDecrypt(arquivo, saida, env = process.env) {
  if (!arquivo || !saida) throw new Error('Uso: backup-mysql.cjs decrypt <arquivo.sql.gz.enc> <saida.sql.gz>');
  const key = parseKey(env.BACKUP_ENCRYPTION_KEY);
  const file = path.resolve(arquivo);
  const manifestFile = `${file}.manifest.json`;
  // Com manifesto ao lado, ele é conferido (HMAC e SHA-256); a tag GCM é sempre conferida
  // numa passada sem saída, antes de gravar qualquer byte em claro.
  if (fs.existsSync(manifestFile)) await verifyBackup(file, manifestFile, key);
  else {
    console.warn(`[decrypt] sem manifesto (${path.basename(manifestFile)}): só a tag GCM será conferida.`);
    await verifyEncryptedFile(file, key);
  }
  try {
    await pipeline(createDecryptStream(file, key), fs.createWriteStream(saida, { mode: 0o600 }));
  } catch (erro) {
    fs.rmSync(saida, { force: true });
    throw erro;
  }
  console.log(`[decrypt] ok: ${saida} (contém dados pessoais em claro; apague depois de usar)`);
}

async function main(argv = process.argv.slice(2)) {
  const [comando = 'backup', ...args] = argv;
  if (comando === 'backup') { await commandBackup(); return; }
  if (comando === 'restore-test') { if (!(await commandRestoreTest(args[0]))) process.exitCode = 1; return; }
  if (comando === 'decrypt') { await commandDecrypt(args[0], args[1]); return; }
  if (comando === 'gen-key') { console.log(crypto.randomBytes(32).toString('base64')); return; }
  throw new Error(`Comando desconhecido: ${comando} (use backup, restore-test, decrypt ou gen-key)`);
}

module.exports = {
  parseKey,
  createEncryptStream,
  createDecryptStream,
  openPlainSql,
  dbConfig,
  mysqlClientAvailable,
  escolherMetodo,
  dumpWithMysql2,
  createInsertCounter,
  mysqldumpArgs,
  splitSqlStatements,
  compareCounts,
  restoreSchemaName,
  s3Config,
  sha256File,
  verifyEncryptedFile,
  signManifest,
  verifyManifest,
  verifyBackup,
  commandRestoreTest,
  commandDecrypt,
  main,
};

if (require.main === module) {
  main().catch((erro) => {
    // Só a mensagem: nada de stack com parâmetros de conexão.
    console.error(`[backup] erro: ${erro.message}`);
    process.exitCode = 1;
  });
}
