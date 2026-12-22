import type { PassoRoteiro } from '@/services/planosAula';
import { TextoPlano } from './TextoPlano';

export interface PlanoParaLer {
  titulo: string;
  numero: number | null;
  /** Linha acima do título; padrão "Plano de aula · versão N". */
  selo?: string;
  duracao: number;
  objetivo: string;
  roteiro: PassoRoteiro[];
  atividade_offline: string;
  perguntas: string[];
  materiais: Array<{ id: string; nome: string; tipo?: 'pdf' | 'imagem'; url?: string | null }>;
  bncc: Array<{ id: number; codigo: string; descricao: string }>;
}

const minutos = (m: number) => (m === 1 ? '1 min' : `${m} min`);

/** Plano de aula para ler e imprimir: o mesmo desenho na turma e na prévia do console. Só texto puro. */
export function PlanoAulaLeitura({ plano }: { plano: PlanoParaLer }) {
  let inicio = 0;
  return <article className="plano-leitura" aria-label={`Plano de aula: ${plano.titulo}`}>
    <header>
      <p className="plano-leitura-rotulo">{plano.selo ?? `Plano de aula${plano.numero ? ` · versão ${plano.numero}` : ''}`}</p>
      <h2>{plano.titulo}</h2>
      {plano.duracao > 0 && <p className="plano-leitura-meta">Duração prevista: {minutos(plano.duracao)}</p>}
    </header>
    {plano.objetivo && <section><h3>Objetivo</h3><TextoPlano texto={plano.objetivo} /></section>}
    {plano.roteiro.length > 0 && <section>
      <h3>Roteiro</h3>
      <ol className="plano-roteiro">{plano.roteiro.map((passo) => {
        const de = inicio;
        inicio += passo.minutos;
        return <li key={passo.id}>
          <span className="plano-roteiro-tempo">{de}–{inicio} min</span>
          <div><strong>{passo.titulo}</strong>{passo.descricao && <TextoPlano texto={passo.descricao} />}</div>
        </li>;
      })}</ol>
    </section>}
    {plano.atividade_offline && <section><h3>Atividade offline</h3><TextoPlano texto={plano.atividade_offline} /></section>}
    {plano.perguntas.length > 0 && <section><h3>Perguntas para discussão</h3><ol className="plano-perguntas">{plano.perguntas.map((p, i) => <li key={i}>{p}</li>)}</ol></section>}
    {plano.materiais.length > 0 && <section>
      <h3>Material para imprimir</h3>
      <ul className="plano-materiais">{plano.materiais.map((m) => <li key={m.id}>
        {m.url ? <a href={m.url} target="_blank" rel="noopener noreferrer">{m.nome}</a> : <span>{m.nome}</span>}
        {m.tipo && <small>{m.tipo === 'pdf' ? 'PDF' : 'Imagem'}</small>}
      </li>)}</ul>
    </section>}
    {plano.bncc.length > 0 && <section>
      <h3>Habilidades da BNCC</h3>
      <ul className="plano-bncc">{plano.bncc.map((h) => <li key={h.id}><strong>{h.codigo}</strong> {h.descricao}</li>)}</ul>
    </section>}
  </article>;
}
