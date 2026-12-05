// node --test scripts/backup-mysql.test.cjs (npm run test:backup). Sem banco: cobre
// criptografia, escrita do dump, divisão de comandos SQL e conferência de contagens.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { Readable, PassThrough } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const mysql = require('mysql2');
const b = require('./backup-mysql.cjs');

const KEY = crypto.randomBytes(32);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-backup-test-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function coletar(stream) {
  const partes = [];
  for await (const c of stream) partes.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
  return Buffer.concat(partes);
}

async function cifrar(conteudo, nome) {
  const file = path.join(tmp, nome);
  await pipeline(Readable.from([conteudo]), zlib.createGzip(), b.createEncryptStream(KEY), fs.createWriteStream(file));
  return file;
}

async function statements(texto, tamanho = Infinity) {
  const bytes = Buffer.from(texto, 'utf8');
  const pedacos = [];
  for (let i = 0; i < bytes.length; i += Math.min(tamanho, bytes.length)) pedacos.push(bytes.subarray(i, i + tamanho));
  const saida = [];
  for await (const s of b.splitSqlStatements(Readable.from(pedacos))) saida.push(s);
  return saida;
}

test('parseKey aceita hex de 64 caracteres ou base64 de 32 bytes', () => {
  assert.equal(b.parseKey(KEY.toString('hex')).length, 32);
  assert.deepEqual(b.parseKey(KEY.toString('base64')), KEY);
  assert.throws(() => b.parseKey(''), /não configurada/);
  assert.throws(() => b.parseKey('curta'), /32 bytes/);
});

test('cifra e decifra (gzip + AES-256-GCM) e o arquivo não tem texto claro', async () => {
  const sql = "INSERT INTO `usuario` VALUES (1,'maria@escola.com');\n".repeat(50);
  const file = await cifrar(sql, 'ok.sql.gz.enc');
  const bruto = fs.readFileSync(file);
  assert.ok(bruto.subarray(0, 7).equals(Buffer.from('SPBKP1\n')));
  assert.ok(!bruto.includes('maria'));
  const plano = await coletar(b.openPlainSql(file, KEY));
  assert.equal(plano.toString('utf8'), sql);
});

test('arquivo alterado ou chave errada falham na decifragem', async () => {
  const file = await cifrar('SELECT 1;\n'.repeat(1000), 'alterado.sql.gz.enc');
  await assert.rejects(coletar(b.openPlainSql(file, crypto.randomBytes(32))), /decifrar|unable|auth/i);

  const bruto = fs.readFileSync(file);
  bruto[40] ^= 0xff;
  const adulterado = path.join(tmp, 'adulterado.sql.gz.enc');
  fs.writeFileSync(adulterado, bruto);
  await assert.rejects(coletar(b.openPlainSql(adulterado, KEY)));
});

test('splitSqlStatements respeita strings, identificadores, comentários e pedaços', async () => {
  const sql = [
    '-- comentário com ; no meio',
    '/*!40101 SET NAMES utf8mb4 */;',
    "INSERT INTO `a;b` VALUES ('x;y', 'it\\'s', \"d;q\", 'linha\\nnova', 'barra\\\\');",
    '# outro comentário;',
    'CREATE TABLE `t` (`id` int COMMENT \'col; com ponto e vírgula\') /* bloco; */;',
    'SELECT 1',
  ].join('\n');
  const esperado = [
    '/*!40101 SET NAMES utf8mb4 */',
    "INSERT INTO `a;b` VALUES ('x;y', 'it\\'s', \"d;q\", 'linha\\nnova', 'barra\\\\')",
    "CREATE TABLE `t` (`id` int COMMENT 'col; com ponto e vírgula') /* bloco; */",
    'SELECT 1',
  ];
  assert.deepEqual(await statements(sql), esperado);
  // Pedaços de 1 a 7 bytes: o estado precisa atravessar o limite de cada chunk.
  for (const tamanho of [1, 2, 3, 7]) assert.deepEqual(await statements(sql, tamanho), esperado);
  // UTF-8 de vários bytes cortado ao meio também.
  assert.deepEqual(await statements("INSERT INTO t VALUES ('ação');", 1), ["INSERT INTO t VALUES ('ação')"]);
});

test('splitSqlStatements recusa DELIMITER (rotinas exigem o cliente mysql)', async () => {
  await assert.rejects(statements('DELIMITER ;;\nCREATE TRIGGER x;;\n'), /DELIMITER/);
});

test('dumpWithMysql2 gera SQL restaurável com os valores intactos e conta as linhas', async () => {
  const linhas = [
    { id: 1, nome: "O'Brien; \"Ana\"\n\\ ção 🎮", dados: '{"a": [1, 2]}', foto: Buffer.from([0, 1, 255]), nascimento: '2015-02-03', nulo: null },
    { id: 2, nome: 'x'.repeat(10), dados: null, foto: null, nascimento: '2016-12-31 23:59:59', nulo: null },
  ];
  const db = {
    meta: async (sql) => {
      if (sql.includes('information_schema.TABLES')) return [{ name: 'aluno', type: 'BASE TABLE' }, { name: 'vazia', type: 'BASE TABLE' }, { name: 'resumo', type: 'VIEW' }];
      if (sql.includes('information_schema.COLUMNS')) return ['id', 'nome', 'dados', 'foto', 'nascimento', 'nulo'].map((name) => ({ name }));
      if (sql.startsWith('SHOW CREATE TABLE')) return [{ 'Create Table': 'CREATE TABLE `x` (\n  `id` int NOT NULL\n)' }];
      if (sql.startsWith('SHOW CREATE VIEW')) return [{ 'Create View': 'CREATE ALGORITHM=UNDEFINED DEFINER=`avnadmin`@`%` SQL SECURITY DEFINER VIEW `resumo` AS select `defaultdb`.`aluno`.`id` AS `id` from `defaultdb`.`aluno`' }];
      throw new Error(`consulta inesperada: ${sql}`);
    },
    rows: (sql) => Readable.from(sql.includes('`aluno`') ? linhas : []),
  };
  const out = new PassThrough();
  const texto = coletar(out);
  const r = await b.dumpWithMysql2(db, 'defaultdb', out, { escape: mysql.escape, escapeId: mysql.escapeId });
  out.end();
  const sql = (await texto).toString('utf8');

  assert.deepEqual(r.tabelas, { aluno: 2, vazia: 0 });
  assert.deepEqual(r.views, ['resumo']);
  assert.ok(!sql.includes('DEFINER=`avnadmin`'));
  assert.ok(!sql.includes('`defaultdb`.'));

  const comandos = await statements(sql, 5);
  const insert = comandos.find((c) => c.startsWith('INSERT INTO `aluno`'));
  assert.ok(insert);
  // Os valores escapados voltam exatamente aos originais quando o MySQL os interpreta.
  assert.ok(insert.includes(mysql.escape(linhas[0].nome)));
  assert.ok(insert.includes("X'0001ff'"));
  assert.ok(insert.includes("'{\\\"a\\\": [1, 2]}'"));
  assert.equal(comandos.filter((c) => c.startsWith('INSERT INTO `vazia`')).length, 0);
  assert.ok(comandos.includes('SET FOREIGN_KEY_CHECKS = 0'));
});

test('createInsertCounter conta linhas da saída do mysqldump sem alterá-la', async () => {
  const dump = [
    '-- MySQL dump 10.13',
    '/*!40101 SET NAMES utf8mb4 */;',
    'CREATE TABLE `usuario` (`id` int);',
    "INSERT INTO `usuario` VALUES (1,'a\\nb');",
    "INSERT INTO `usuario` VALUES (2,'INSERT INTO `falso` VALUES (3)');",
    'INSERT INTO `crase``dupla` VALUES (1);',
    "INSERT INTO `turma` VALUES (1,'" + 'x'.repeat(2000) + "');",
    '',
  ].join('\n');
  const tabelas = {};
  const contador = b.createInsertCounter(tabelas);
  const saida = coletar(contador);
  const bytes = Buffer.from(dump, 'utf8');
  for (let i = 0; i < bytes.length; i += 13) contador.write(bytes.subarray(i, i + 13));
  contador.end();
  assert.equal((await saida).toString('utf8'), dump);
  assert.deepEqual(tabelas, { usuario: 2, 'crase`dupla': 1, turma: 1 });
});

test('mysqldumpArgs usa transação consistente, um INSERT por linha e senha fora da linha de comando', () => {
  const args = b.mysqldumpArgs('/tmp/x.cnf', 'defaultdb');
  assert.equal(args[0], '--defaults-extra-file=/tmp/x.cnf');
  for (const flag of ['--single-transaction', '--skip-extended-insert', '--set-gtid-purged=OFF', '--hex-blob']) assert.ok(args.includes(flag));
  assert.ok(!args.some((a) => a.startsWith('--password')));
  assert.equal(args.at(-1), 'defaultdb');
});

test('compareCounts aponta tabelas ausentes, extras e contagens diferentes', () => {
  assert.deepEqual(b.compareCounts({ a: 1, b: 0 }, { a: 1, b: 0 }), []);
  assert.deepEqual(b.compareCounts({ a: 1, b: 2 }, { a: 3, c: 0 }), [
    'a: esperado 1, restaurado 3',
    'tabela ausente: b',
    'tabela inesperada: c',
  ]);
});

test('restoreSchemaName gera nome temporário reconhecível e curto', () => {
  const nome = b.restoreSchemaName('defaultdb', new Date('2026-12-05T10:20:30Z'));
  assert.equal(nome, 'defaultdb_restore_test_20261205102030');
  assert.ok(b.restoreSchemaName('x'.repeat(80)).length <= 64);
});

test('s3Config só liga com bucket e credenciais e força o prefixo backups/', () => {
  assert.equal(b.s3Config({}), null);
  assert.equal(b.s3Config({ S3_BUCKET_NAME: 'b' }), null);
  const base = { S3_BUCKET_NAME: 'b', AWS_ACCESS_KEY_ID: 'k', AWS_SECRET_ACCESS_KEY: 's' };
  assert.equal(b.s3Config(base).prefixo, 'backups/mysql/');
  assert.equal(b.s3Config({ ...base, BACKUP_S3_PREFIX: 'outro' }).prefixo, 'backups/outro/');
  assert.equal(b.s3Config({ ...base, BACKUP_S3_UPLOAD: 'false' }), null);
});

test('escolherMetodo respeita BACKUP_METHOD e cai para mysql2 sem cliente MySQL', () => {
  assert.equal(b.escolherMetodo({ BACKUP_METHOD: 'mysql2' }, 'mysqldump'), 'mysql2');
  assert.equal(b.escolherMetodo({}, 'binario-que-nao-existe'), 'mysql2');
  assert.throws(() => b.escolherMetodo({ BACKUP_METHOD: 'mysqldump' }, 'binario-que-nao-existe'), /não foi encontrado/);
});

// ---------------------------------------------------------------------------
// Manifesto assinado e verificação antes do restore
// ---------------------------------------------------------------------------

async function backupComManifesto(nome, conteudo = "INSERT INTO `t` VALUES (1);\n".repeat(200)) {
  const file = await cifrar(conteudo, nome);
  const manifesto = b.signManifest({
    formato: 'secureplay-mysql-backup/1',
    arquivo: nome,
    banco: 'defaultdb',
    sha256: await b.sha256File(file),
    tabelas: { t: 200 },
    views: [],
  }, KEY);
  fs.writeFileSync(`${file}.manifest.json`, JSON.stringify(manifesto));
  return { file, manifesto };
}

function adulterar(file) {
  const bruto = fs.readFileSync(file);
  bruto[30] ^= 0xff;
  fs.writeFileSync(file, bruto);
}

test('manifesto: HMAC-SHA256 com chave derivada (HKDF) confere e recusa alteração, outra chave e falta de assinatura', async () => {
  const { manifesto } = await backupComManifesto('assinado.sql.gz.enc');
  assert.match(manifesto.hmac, /^[0-9a-f]{64}$/);
  // A chave do HMAC é derivada: não é um HMAC direto com a chave de cifra.
  const { hmac, ...corpo } = manifesto;
  assert.notEqual(hmac, crypto.createHmac('sha256', KEY).update(JSON.stringify(corpo)).digest('hex'));
  assert.equal(b.verifyManifest(manifesto, KEY), manifesto);
  // Ordem dos campos não importa.
  assert.ok(b.verifyManifest(Object.fromEntries(Object.entries(manifesto).reverse()), KEY));
  assert.throws(() => b.verifyManifest({ ...manifesto, tabelas: { t: 199 } }, KEY), /não confere/);
  assert.throws(() => b.verifyManifest({ ...manifesto, sha256: 'f'.repeat(64) }, KEY), /não confere/);
  assert.throws(() => b.verifyManifest(manifesto, crypto.randomBytes(32)), /não confere/);
  assert.throws(() => b.verifyManifest(corpo, KEY), /sem assinatura/);
});

test('verifyEncryptedFile confere a tag GCM do arquivo inteiro sem produzir saída', async () => {
  const { file } = await backupComManifesto('gcm-ok.sql.gz.enc');
  await b.verifyEncryptedFile(file, KEY);
  adulterar(file);
  await assert.rejects(b.verifyEncryptedFile(file, KEY), /decifrar/);
});

test('verifyBackup: manifesto assinado, SHA-256 e tag GCM, nessa ordem', async () => {
  const ok = await backupComManifesto('verifica-ok.sql.gz.enc');
  assert.deepEqual(await b.verifyBackup(ok.file, `${ok.file}.manifest.json`, KEY), ok.manifesto);

  // Arquivo alterado com manifesto refeito e assinado (quem tem a chave): só a tag pega.
  const gcm = await backupComManifesto('verifica-gcm.sql.gz.enc');
  adulterar(gcm.file);
  const refeito = b.signManifest({ ...gcm.manifesto, sha256: await b.sha256File(gcm.file) }, KEY);
  fs.writeFileSync(`${gcm.file}.manifest.json`, JSON.stringify(refeito));
  await assert.rejects(b.verifyBackup(gcm.file, `${gcm.file}.manifest.json`, KEY), /tag GCM; nada foi restaurado/);

  // Arquivo alterado com o manifesto original: o SHA-256 pega.
  const sha = await backupComManifesto('verifica-sha.sql.gz.enc');
  adulterar(sha.file);
  await assert.rejects(b.verifyBackup(sha.file, `${sha.file}.manifest.json`, KEY), /SHA-256/);
});

test('restore-test recusa antes de conectar ao banco quando a verificação falha', async () => {
  const { file, manifesto } = await backupComManifesto('restore-recusado.sql.gz.enc');
  adulterar(file);
  fs.writeFileSync(`${file}.manifest.json`, JSON.stringify(b.signManifest({ ...manifesto, sha256: await b.sha256File(file) }, KEY)));
  // DB_* apontam para uma porta onde nada escuta: se o restore tentasse conectar, o erro seria outro.
  const env = { BACKUP_ENCRYPTION_KEY: KEY.toString('base64'), DB_HOST: '127.0.0.1', DB_PORT: '1', DB_USER: 'x', DB_NAME: 'defaultdb' };
  await assert.rejects(b.commandRestoreTest(file, env), /tag GCM; nada foi restaurado/);

  const outro = await backupComManifesto('restore-manifesto.sql.gz.enc');
  fs.writeFileSync(`${outro.file}.manifest.json`, JSON.stringify({ ...outro.manifesto, tabelas: { t: 1 } }));
  await assert.rejects(b.commandRestoreTest(outro.file, env), /Assinatura do manifesto/);
});

test('decrypt não grava nada em claro se a tag GCM não confere', async () => {
  const { file } = await backupComManifesto('decrypt.sql.gz.enc');
  const env = { BACKUP_ENCRYPTION_KEY: KEY.toString('base64') };
  const saida = path.join(tmp, 'decrypt-saida.sql.gz');
  await b.commandDecrypt(file, saida, env);
  assert.ok(fs.statSync(saida).size > 0);
  fs.rmSync(saida);
  adulterar(file);
  fs.rmSync(`${file}.manifest.json`);
  await assert.rejects(b.commandDecrypt(file, saida, env), /decifrar/);
  assert.equal(fs.existsSync(saida), false);
});
