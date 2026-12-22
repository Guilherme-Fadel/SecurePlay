import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { obterBnccTurma, type LinhaBncc } from '@/services/bncc';

const pct = (valor: number | null) => (valor === null ? '—' : `${valor}%`);

function Linha({ h }: { h: LinhaBncc }) {
  return <li className="turma-painel-aula">
    <div><strong>{h.codigo} · {h.descricao}</strong><small>{[h.eixo, `${h.aulas} ${h.aulas === 1 ? 'aula' : 'aulas'} na jornada`].filter(Boolean).join(' · ')}</small></div>
    <div className="turma-painel-barra" role="img" aria-label={h.conclusao === null ? 'Sem alunos na turma' : `${h.conclusao}% de conclusão`}><span style={{ width: `${h.conclusao ?? 0}%` }} /></div>
    <span className="turma-painel-num">{pct(h.conclusao)}</span>
    <span className="turma-painel-num">{pct(h.acertoQuiz)}</span>
  </li>;
}

/** Seção "BNCC" do painel da turma (R8): por habilidade marcada nas aulas da jornada, só números agregados. */
export function BnccDaTurma({ turmaId, empresaId }: { turmaId: number; empresaId?: number }) {
  const query = useCachedQuery(adminQueryKey('classes', empresaId, { turmaId, bncc: true }), () => obterBnccTurma(turmaId));
  const linhas = query.data?.habilidades;
  return <div>
    <h2>Habilidades da BNCC</h2>
    {!linhas ? <p>{query.loading ? 'Carregando…' : 'Não foi possível carregar as habilidades da BNCC.'}</p>
      : linhas.length === 0 ? <p>Nenhuma aula da jornada está marcada com habilidades da BNCC.</p> : <>
        <p className="turma-painel-cabecalho"><span>Habilidade</span><span>Conclusão das aulas</span><span>Acerto no quiz</span></p>
        <ul className="turma-painel-aulas">{linhas.map((h) => <Linha key={h.habilidadeId} h={h} />)}</ul>
        <p><small>Conclusão: alunos da turma que concluíram as aulas marcadas com a habilidade, sobre o total possível.</small></p>
      </>}
  </div>;
}
