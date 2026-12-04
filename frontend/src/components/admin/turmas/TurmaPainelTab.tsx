import { AppButton } from '@/components/ui/buttons/AppButton';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { obterPainelTurma, type AulaDoPainel } from '@/services/turmas';
import type { EscopoTurmas } from './turmaUi';
import './turma-painel.css';

const percentual = (parte: number, total: number) => (total ? Math.round((parte / total) * 100) : 0);

function BarraAula({ aula }: { aula: AulaDoPainel }) {
  const pct = percentual(aula.concluiram, aula.total);
  return <li className="turma-painel-aula">
    <div><strong>{aula.titulo}</strong><small>{aula.modulo}</small></div>
    <div className="turma-painel-barra" role="img" aria-label={`${aula.concluiram} de ${aula.total} alunos concluíram`}><span style={{ width: `${pct}%` }} /></div>
    <span className="turma-painel-num">{aula.concluiram}/{aula.total}</span>
    <span className="turma-painel-num">{aula.mediaAcerto === null ? '—' : `${aula.mediaAcerto}%`}</span>
  </li>;
}

/** Abre a impressão só com o painel; "Salvar como PDF" do navegador gera o arquivo. */
function imprimirPainel() {
  const limpar = () => { document.body.classList.remove('imprimindo-painel'); window.removeEventListener('afterprint', limpar); };
  document.body.classList.add('imprimindo-painel');
  window.addEventListener('afterprint', limpar);
  window.print();
}

/** Andamento da turma: quem está parado, quanto cada aula avançou e onde a turma mais erra. */
export function TurmaPainelTab({ escopo, turmaId }: { escopo: EscopoTurmas; turmaId: number }) {
  const query = useCachedQuery(adminQueryKey('classes', escopo.empresaId, { turmaId, painel: true }), () => obterPainelTurma(turmaId));
  if (query.loading && !query.data) return <LoadingIndicator label="Carregando painel" />;
  if (!query.data) return <p role="alert">Não foi possível carregar o painel. <AppButton variant="ghost" size="sm" onClick={query.refetch}>Tentar novamente</AppButton></p>;
  const painel = query.data;
  return <section className="turma-painel" aria-label="Painel da turma">
    <div className="turma-painel-acoes"><AppButton variant="ghost" size="sm" onClick={imprimirPainel}>Imprimir ou salvar em PDF</AppButton></div>
    <p className="turma-painel-impressao">Relatório de andamento da turma · gerado em {new Date().toLocaleDateString('pt-BR')}</p>
    <dl className="turma-painel-totais">
      <div><dt>Alunos</dt><dd>{painel.totalAlunos}</dd></div>
      <div><dt>Ativos nos últimos 7 dias</dt><dd>{painel.ativosUltimos7Dias}</dd></div>
      <div><dt>XP médio</dt><dd>{painel.xpMedio.toLocaleString('pt-BR')}</dd></div>
    </dl>
    {painel.aulasComMaisErros.length > 0 && <div>
      <h2>Onde a turma mais erra</h2>
      <ol className="turma-painel-lista">{painel.aulasComMaisErros.map((aula) => <li key={aula.id}><strong>{aula.titulo}</strong><small>{aula.modulo} · acerto médio {aula.mediaAcerto}% em {aula.tentativasQuiz} quizzes. Vale revisar em sala.</small></li>)}</ol>
    </div>}
    <div>
      <h2>Alunos sem atividade há 7 dias ou mais</h2>
      {painel.parados.length === 0 ? <p>Nenhum aluno parado. Boa!</p>
        : <ul className="turma-painel-lista">{painel.parados.map((aluno) => <li key={aluno.id}><strong>{aluno.apelido ? `${aluno.nome} (${aluno.apelido})` : aluno.nome}</strong><small>{aluno.diasParado === null ? 'Ainda não começou' : `Parado há ${aluno.diasParado} dias`}</small></li>)}</ul>}
    </div>
    <div>
      <h2>Aulas da jornada</h2>
      {painel.aulas.length === 0 ? <p>A turma ainda não tem módulos na jornada.</p> : <>
        <p className="turma-painel-cabecalho"><span>Aula</span><span>Concluídas</span><span>Acerto no quiz</span></p>
        <ul className="turma-painel-aulas">{painel.aulas.map((aula) => <BarraAula key={aula.id} aula={aula} />)}</ul>
      </>}
    </div>
  </section>;
}
