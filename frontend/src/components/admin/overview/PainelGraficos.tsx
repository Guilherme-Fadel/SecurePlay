import { useState, type CSSProperties } from 'react';
import type { PainelAdministrativo } from '@/services/adminPainel';
import { PainelInfo } from './PainelInfo';
import type { ChaveExplicacao } from './painelExplicacoes';
import { diaCurto, diaLongo, numero, percentual } from './painelFormat';

type Serie = PainelAdministrativo['serie'];
const SERIES = [
  { chave: 'aulas', rotulo: 'Aulas', classe: 'is-aulas' },
  { chave: 'missoes', rotulo: 'Missões', classe: 'is-missoes' },
  { chave: 'partidas', rotulo: 'Jogos', classe: 'is-jogos' },
] as const;

export function PainelSecao({ titulo, texto, info, acao, className, children }: { titulo: string; texto?: string; info?: ChaveExplicacao; acao?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return <section className={['painel-secao', className].filter(Boolean).join(' ')}>
    <header className="painel-secao-topo"><div><h2>{titulo}{info && <PainelInfo chave={info} rotulo={titulo} />}</h2>{texto && <p>{texto}</p>}</div>{acao}</header>
    {children}
  </section>;
}

export type PontoColuna = { chave: string; rotulo: string; titulo: string; partes: Array<{ classe: string; valor: number }>; dica: Array<{ classe?: string; rotulo: string; valor: string }> };

/** Colunas empilhadas no mesmo desenho da "Atividade por dia", com detalhe ao passar o mouse ou focar (Relatório da escola, Saúde do sistema). */
export function PainelColunas({ pontos, max, legenda, className, densoAcima = 6 }: { pontos: PontoColuna[]; max: number; legenda: Array<{ classe: string; rotulo: string }>; className?: string; densoAcima?: number }) {
  const [ativo, setAtivo] = useState<number | null>(null);
  const foco = ativo === null ? null : pontos[ativo];
  return <>
    <ul className="painel-legenda" aria-label="Legenda">{legenda.map((l) => <li key={l.classe}><i className={l.classe} aria-hidden="true" />{l.rotulo}</li>)}</ul>
    <div className={['painel-colunas', className, pontos.length > densoAcima && 'is-denso'].filter(Boolean).join(' ')} onMouseLeave={() => setAtivo(null)}>
      {pontos.map((p, index) => <div key={p.chave} className={`painel-coluna${ativo === index ? ' is-ativo' : ''}`} tabIndex={0} role="img"
        aria-label={`${p.titulo}: ${p.dica.map((d) => `${d.rotulo} ${d.valor}`).join(', ')}`}
        onMouseEnter={() => setAtivo(index)} onFocus={() => setAtivo(index)} onBlur={() => setAtivo(null)}>
        <div className="painel-coluna-pilha">
          {p.partes.map((parte) => parte.valor > 0 && <i key={parte.classe} className={parte.classe} style={{ height: `${(parte.valor / Math.max(1, max)) * 100}%` }} />)}
        </div>
        <small aria-hidden="true">{p.rotulo}</small>
      </div>)}
      {foco && ativo !== null && <div className="painel-dica" role="status" style={{ '--x': `${((ativo + 0.5) / pontos.length) * 100}%` } as CSSProperties}>
        <strong>{foco.titulo}</strong>
        {foco.dica.map((d) => <span key={d.rotulo}>{d.classe && <i className={d.classe} aria-hidden="true" />}{d.rotulo}<b>{d.valor}</b></span>)}
      </div>}
    </div>
  </>;
}

/** Barras empilhadas por dia: aulas, missões e jogos, com detalhe ao passar o mouse ou focar. */
export function PainelAtividade({ serie, dias }: { serie: Serie; dias: number }) {
  const [ativo, setAtivo] = useState<number | null>(null);
  const totais = serie.map((d) => d.aulas + d.missoes + d.partidas);
  const max = Math.max(1, ...totais);
  const passoRotulo = dias > 7 ? 5 : 1;
  const vazio = totais.every((t) => t === 0);
  const foco = ativo === null ? null : serie[ativo];
  return <PainelSecao titulo="Atividade por dia" info="atividade" texto="Aulas concluídas, missões diárias e partidas de jogos. Horário de Brasília; o dia de hoje ainda está em andamento.">
    <ul className="painel-legenda" aria-label="Legenda">{SERIES.map((s) => <li key={s.chave}><i className={s.classe} aria-hidden="true" />{s.rotulo}</li>)}</ul>
    <div className={`painel-colunas${dias > 7 ? ' is-denso' : ''}`} onMouseLeave={() => setAtivo(null)}>
      {serie.map((d, index) => <div key={d.dia} className={`painel-coluna${ativo === index ? ' is-ativo' : ''}`} tabIndex={0} role="img"
        aria-label={`${diaLongo(d.dia)}: ${d.aulas} aulas, ${d.missoes} missões, ${d.partidas} partidas, ${d.alunos} alunos ativos`}
        onMouseEnter={() => setAtivo(index)} onFocus={() => setAtivo(index)} onBlur={() => setAtivo(null)}>
        <div className="painel-coluna-pilha">
          {SERIES.map((s) => d[s.chave] > 0 && <i key={s.chave} className={s.classe} style={{ height: `${(d[s.chave] / max) * 100}%` }} />)}
        </div>
        <small aria-hidden="true">{index % passoRotulo === (serie.length - 1) % passoRotulo ? diaCurto(d.dia) : ''}</small>
      </div>)}
      {foco && ativo !== null && <div className="painel-dica" role="status" style={{ '--x': `${((ativo + 0.5) / serie.length) * 100}%` } as React.CSSProperties}>
        <strong>{diaLongo(foco.dia)}</strong>
        {SERIES.map((s) => <span key={s.chave}><i className={s.classe} aria-hidden="true" />{s.rotulo}<b>{numero(foco[s.chave])}</b></span>)}
        <span className="painel-dica-total">Alunos ativos<b>{numero(foco.alunos)}</b></span>
      </div>}
    </div>
    {vazio && <p className="painel-nota">Nenhuma atividade registrada neste período.</p>}
    <table className="sr-only"><caption>Atividade por dia</caption><thead><tr><th>Dia</th><th>Aulas</th><th>Missões</th><th>Jogos</th><th>Alunos ativos</th></tr></thead>
      <tbody>{serie.map((d) => <tr key={d.dia}><td>{diaCurto(d.dia)}</td><td>{d.aulas}</td><td>{d.missoes}</td><td>{d.partidas}</td><td>{d.alunos}</td></tr>)}</tbody></table>
  </PainelSecao>;
}

/** Distribuição dos alunos com acesso pelo último sinal de atividade. */
export function PainelEngajamento({ engajamento, total }: { engajamento: PainelAdministrativo['engajamento']; total: number }) {
  const faixas = [
    { chave: 'semana', rotulo: 'Ativos na semana', texto: 'Alguma atividade nos últimos 7 dias', valor: engajamento.semana },
    { chave: 'mes', rotulo: 'Ativos no mês', texto: 'Última atividade entre 8 e 30 dias', valor: engajamento.mes },
    { chave: 'parados', rotulo: 'Parados', texto: 'Sem atividade há mais de 30 dias', valor: engajamento.parados },
    { chave: 'nunca', rotulo: 'Nunca participaram', texto: 'Nenhuma aula, missão ou jogo ainda', valor: engajamento.nunca },
  ];
  return <PainelSecao titulo="Engajamento dos alunos" info="engajamento" texto={`${numero(total)} alunos com acesso, pelo último sinal de atividade.`}>
    <div className="painel-faixa" aria-hidden="true">{faixas.map((f) => f.valor > 0 && <i key={f.chave} className={`is-${f.chave}`} style={{ flexGrow: f.valor }} />)}</div>
    <dl className="painel-faixa-lista">{faixas.map((f) => <div key={f.chave}>
      <dt><i className={`is-${f.chave}`} aria-hidden="true" />{f.rotulo}<small>{f.texto}</small></dt>
      <dd><strong>{numero(f.valor)}</strong><span>{percentual(f.valor, total)}%</span></dd>
    </div>)}</dl>
  </PainelSecao>;
}

/** Quantos alunos começaram e concluíram cada módulo ativo. */
export function PainelModulos({ modulos, total }: { modulos: PainelAdministrativo['modulos']; total: number }) {
  return <PainelSecao titulo="Progresso por módulo" info="modulos" texto="Concluiu: fez todas as aulas ativas do módulo. Em andamento: fez ao menos uma.">
    <ul className="painel-legenda" aria-label="Legenda"><li><i className="is-concluiu" aria-hidden="true" />Concluíram</li><li><i className="is-andamento" aria-hidden="true" />Em andamento</li></ul>
    {modulos.length === 0 ? <p className="painel-nota">Nenhum módulo ativo no momento.</p> : <ol className="painel-modulos">{modulos.map((m, index) => {
      const andamento = Math.max(0, m.iniciaram - m.concluiram);
      return <li key={m.id}>
        <div className="painel-modulo-nome"><span className="painel-modulo-ordem">{String(index + 1).padStart(2, '0')}</span><strong>{m.titulo}</strong><small>{numero(m.aulas)} {m.aulas === 1 ? 'aula' : 'aulas'}</small></div>
        <div className="painel-modulo-barra" role="img" aria-label={`${m.titulo}: ${m.concluiram} concluíram e ${andamento} em andamento, de ${total} alunos`}>
          {m.concluiram > 0 && <i className="is-concluiu" style={{ width: `${(m.concluiram / Math.max(1, total)) * 100}%` }} />}
          {andamento > 0 && <i className="is-andamento" style={{ width: `${(andamento / Math.max(1, total)) * 100}%` }} />}
        </div>
        <div className="painel-modulo-numeros"><strong>{percentual(m.concluiram, total)}%</strong><small>{numero(m.concluiram)} concluíram · {numero(andamento)} em andamento</small></div>
      </li>;
    })}</ol>}
  </PainelSecao>;
}
