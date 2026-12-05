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
