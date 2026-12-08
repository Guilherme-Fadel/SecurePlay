/**
 * Texto puro do plano de aula: linha em branco separa parágrafos e linhas que começam com "- " viram lista.
 * Tudo vira nó de texto do React (nunca HTML), então nada do que foi digitado é interpretado.
 */
type Bloco = { tipo: 'paragrafo'; linhas: string[] } | { tipo: 'lista'; itens: string[] };

const ITEM = /^\s*[-*•]\s+/;

export function blocosDoTexto(texto: string): Bloco[] {
  const blocos: Bloco[] = [];
  for (const trecho of texto.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    let atual: Bloco | null = null;
    for (const linha of trecho.split('\n')) {
      if (!linha.trim()) continue;
      const tipo = ITEM.test(linha) ? 'lista' : 'paragrafo';
      if (!atual || atual.tipo !== tipo) {
        atual = tipo === 'lista' ? { tipo, itens: [] } : { tipo, linhas: [] };
        blocos.push(atual);
      }
      if (atual.tipo === 'lista') atual.itens.push(linha.replace(ITEM, '').trim());
      else atual.linhas.push(linha.trim());
    }
  }
  return blocos;
}

export function TextoPlano({ texto, className }: { texto: string; className?: string }) {
  const blocos = blocosDoTexto(texto);
  if (!blocos.length) return null;
  return <div className={className ?? 'plano-texto'}>
    {blocos.map((bloco, i) => bloco.tipo === 'lista'
      ? <ul key={i}>{bloco.itens.map((item, j) => <li key={j}>{item}</li>)}</ul>
      : <p key={i}>{bloco.linhas.map((linha, j) => <span key={j}>{j > 0 && <br />}{linha}</span>)}</p>)}
  </div>;
}
