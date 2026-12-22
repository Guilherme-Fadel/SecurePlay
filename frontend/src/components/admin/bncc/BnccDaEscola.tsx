import { PainelSecao } from '@/components/admin/overview/PainelGraficos';
import { numero } from '@/components/admin/overview/painelFormat';
import type { LinhaBncc } from '@/services/bncc';

const pct = (valor: number | null) => (valor === null ? '—' : `${valor}%`);

/** Seção "BNCC" do Relatório da escola (R8): por habilidade marcada nas aulas da jornada das turmas ativas. */
export function BnccDaEscola({ linhas, meses }: { linhas: LinhaBncc[]; meses: number }) {
  return <PainelSecao titulo="BNCC" texto={`Habilidades e competências marcadas nas aulas da jornada das turmas ativas, com a conclusão e o acerto nos quizzes dos últimos ${meses} meses. Só números agregados.`}>
    {linhas.length === 0 ? <p className="painel-nota">Nenhuma aula da jornada das turmas está marcada com habilidades da BNCC.</p> : <div className="painel-tabela-wrap"><table className="painel-tabela relatorio-escola-tabela">
      <caption className="sr-only">Habilidades da BNCC</caption>
      <thead><tr><th scope="col">Habilidade</th><th scope="col">Eixo</th><th scope="col">Aulas</th><th scope="col">Conclusão das aulas</th><th scope="col">Acerto nos quizzes</th></tr></thead>
      <tbody>{linhas.map((h) => <tr key={h.habilidadeId}>
        <th scope="row">{h.codigo}<small>{h.descricao}</small></th>
        <td>{h.eixo || '—'}</td><td>{numero(h.aulas)}</td><td>{pct(h.conclusao)}</td>
        <td>{pct(h.acertoQuiz)}{h.quizzes > 0 && <small>{numero(h.quizzes)} {h.quizzes === 1 ? 'quiz' : 'quizzes'}</small>}</td>
      </tr>)}</tbody>
    </table></div>}
  </PainelSecao>;
}
