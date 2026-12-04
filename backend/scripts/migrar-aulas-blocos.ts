/**
 * Converte todas as aulas antigas para o formato em blocos (ADR 0004, fase 4).
 *
 *   npm run db:aulas-blocos              # só mostra o plano, não grava
 *   npm run db:aulas-blocos -- --aplicar # grava, uma transação por aula
 *
 * Rode depois das migrações 1794528000000 e 1794528000001. Pode rodar de novo:
 * só aulas ainda no formato antigo são tocadas.
 */
import dataSource from '../src/database/migration-data-source';
import {
  aplicarMigracao,
  planejarMigracao,
  type PlanoAula,
} from '../src/conteudo/admin-aulas/migracao-legado';

const ROTULO: Record<PlanoAula['destino'], string> = {
  publicar: 'publica v1',
  rascunho: 'rascunho  ',
  recusada: 'RECUSADA  ',
};

async function main() {
  const args = process.argv.slice(2);
  if (args.some((a) => a !== '--aplicar')) {
    console.error('Uso: npm run db:aulas-blocos [-- --aplicar]');
    process.exit(2);
  }
  const aplicar = args.includes('--aplicar');
  await dataSource.initialize();
  try {
    const planos = await planejarMigracao(dataSource);
    for (const p of planos) {
      console.log(
        `${ROTULO[p.destino]}  aula ${p.aulaId} (${p.tipo}) "${p.titulo}": ${p.etapas} etapa(s), ${p.perguntas} pergunta(s)`,
      );
      for (const aviso of p.avisos) console.log(`             aviso: ${aviso}`);
      for (const e of [...p.erros, ...p.pendencias]) {
        console.log(`             ${e.caminho}: ${e.mensagem}`);
      }
    }
    const conta = (d: PlanoAula['destino']) =>
      planos.filter((p) => p.destino === d).length;
    console.log(
      `\n${planos.length} aula(s) antigas: ${conta('publicar')} publicadas direto, ${conta('rascunho')} ficam em rascunho com pendências, ${conta('recusada')} recusadas.`,
    );
    if (!aplicar) {
      console.log('Prévia apenas. Para gravar: npm run db:aulas-blocos -- --aplicar');
      return;
    }
    const migradas = await aplicarMigracao(dataSource, planos);
    console.log(`Gravado: ${migradas} aula(s) migradas.`);
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
