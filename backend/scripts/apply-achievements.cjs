const fs = require('fs');
const path = require('path');
const { createDbConnection } = require('./lib/db-connection.cjs');

async function run() {
  const connection = await createDbConnection({ multipleStatements: true });
  try {
    const sql = fs.readFileSync(
      path.join(__dirname, '..', 'database', 'achievements.sql'),
      'utf8',
    );
    await connection.query(sql);
    process.stdout.write('Catálogo de conquistas e Shop aplicado com sucesso.\n');
  } finally {
    await connection.end();
  }
}

run().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
