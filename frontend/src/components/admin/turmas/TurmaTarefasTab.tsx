import { Plus } from 'lucide-react';
import { useOrdenacaoDaGrid, paramsDeOrdenacao } from '@/hooks/useOrdenacaoDaGrid';
import { useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { AdminListToolbar } from '@/components/admin/AdminListLayout';
import { AdminDataGrid } from '@/components/admin/console/AdminDataGrid';
import { AdminGridPagination } from '@/components/admin/console/AdminGridPagination';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { formatarAbertura } from '@/lib/brasiliaTime';
import { listarTarefas, type FiltroTarefas, type TarefaResumo } from '@/services/tarefas';
import { NovaTarefaDialog } from './NovaTarefaDialog';
import { AcompanhamentoTarefaDialog, CancelarTarefaDialog, EditarTarefaDialog } from './TarefaDialogs';
import { feitas, percentualFeitas, rotuloSituacao } from './tarefaTurma';
import { podePedagogico, type EscopoTurmas } from './turmaUi';
import './turma-painel.css';
import { AdminAcoesMenu } from '@/components/admin/AdminAcoesMenu';

type Acao = { tipo: 'acompanhar' | 'editar' | 'cancelar'; tarefa: TarefaResumo };

function Progresso({ tarefa }: { tarefa: TarefaResumo }) {
  const { contagem } = tarefa;
  const total = feitas(contagem);
  return <div className="turma-tarefa-progresso">
    <div className="turma-painel-barra" role="img" aria-label={`${total} de ${contagem.total_alunos} alunos fizeram`}><span style={{ width: `${percentualFeitas(contagem)}%` }} /></div>
    <small>{total}/{contagem.total_alunos} fizeram{contagem.atrasadas ? ` · ${contagem.atrasadas} com atraso` : ''}</small>
  </div>;
}

/** Tarefas com prazo da turma: lista, nova tarefa, editar prazo, cancelar e acompanhamento por aluno. */
export function TurmaTarefasTab({ escopo, turmaId, ativa: turmaAtiva }: { escopo: EscopoTurmas; turmaId: number; ativa: boolean }) {
  // Suporte só vê: sem criar, editar nem cancelar. O aviso de arquivada usa `turmaAtiva`.
  const edita = podePedagogico(escopo);
  const ativa = turmaAtiva && edita;
  const [situacao, setSituacao] = useState<FiltroTarefas>('em_andamento');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [criando, setCriando] = useState(false);
  const [acao, setAcao] = useState<Acao | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ordenacao, setOrdenacao] = useOrdenacaoDaGrid(`turma:${turmaId}:tarefas:ordem`);
  const filtros = { situacao, page, pageSize, ...paramsDeOrdenacao(ordenacao) };
  const query = useCachedQuery(adminQueryKey('classes', escopo.empresaId, { turmaId, tarefas: filtros }), () => listarTarefas(turmaId, filtros));
  const resultado = query.data ?? { items: [], page: 1, pageSize, total: 0, totalPages: 0 };
  const concluir = (mensagem: string) => { setAcao(null); setCriando(false); setAviso(mensagem); query.refetch(); };
  const vazio = situacao === 'em_andamento' ? 'Nenhuma tarefa em andamento. Crie uma para a turma.' : situacao === 'encerradas' ? 'Nenhuma tarefa com prazo encerrado.' : 'Nenhuma tarefa cancelada.';
  return (
    <section aria-label="Tarefas da turma">
      {aviso && <AdminFeedback>{aviso}</AdminFeedback>}
      <AdminDataGrid
        columns={[
          { key: 'tarefa', label: 'Tarefa', ordenar: 'texto', render: (tarefa) => <div className="turma-tarefa-info">
            <button type="button" className="turma-link" onClick={() => setAcao({ tipo: 'acompanhar', tarefa })}>{tarefa.titulo}</button>
            <small>{tarefa.tipo === 'aula' ? 'Aula' : 'Jogo'}{tarefa.titulo_personalizado ? `: ${tarefa.alvo_nome}` : ''}</small>
          </div> },
          { key: 'prazo', label: 'Prazo', ordenar: 'data', render: (tarefa) => <div className="turma-tarefa-info">
            <span>{formatarAbertura(tarefa.prazo)}</span>
            <small>{tarefa.situacao === 'agendada' ? `Começa ${formatarAbertura(tarefa.comeca_em)}` : rotuloSituacao(tarefa.situacao)}</small>
          </div> },
          { key: 'progresso', label: 'Progresso', render: (tarefa) => <Progresso tarefa={tarefa} /> },
          { key: 'acoes', label: 'Ações', className: 'admin-grid-icon-column', render: (tarefa) => <AdminAcoesMenu rotulo={tarefa.titulo} acoes={[
            { chave: 'alunos', rotulo: 'Ver alunos', onSelect: () => setAcao({ tipo: 'acompanhar', tarefa }) },
            tarefa.status === 'aberta' && ativa && { chave: 'prazo', rotulo: 'Editar prazo', onSelect: () => setAcao({ tipo: 'editar', tarefa }) },
            tarefa.status === 'aberta' && edita && { chave: 'cancelar', rotulo: 'Cancelar tarefa', perigo: true, onSelect: () => setAcao({ tipo: 'cancelar', tarefa }) },
          ]} /> },
        ]}
        rows={resultado.items}
        rowKey={(tarefa) => tarefa.id}
        ordenacao={ordenacao}
        onOrdenacaoChange={(proxima) => { setOrdenacao(proxima); setPage(1); }}
        loading={query.loading}
        error={query.error ? 'Não foi possível carregar as tarefas.' : undefined}
        onRetry={query.refetch}
        empty={vazio}
        toolbar={<AdminListToolbar actions={ativa ? <AppButton size="control" icon={<Plus size={16} aria-hidden="true" />} onClick={() => { setAviso(null); setCriando(true); }}>Nova tarefa</AppButton> : null}>
          <AppSelect aria-label="Mostrar tarefas" value={situacao} onChange={(event) => { setSituacao(event.target.value as FiltroTarefas); setPage(1); }}>
            <option value="em_andamento">Em andamento</option>
            <option value="encerradas">Prazo encerrado</option>
            <option value="canceladas">Canceladas</option>
          </AppSelect>
        </AdminListToolbar>}
        footer={!query.loading && !query.error ? <AdminGridPagination page={page} pageSize={pageSize} total={resultado.total} totalPages={resultado.totalPages} ariaLabel="Paginação de tarefas da turma" onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} /> : null}
      />
      {!turmaAtiva && <p className="turma-hint">Turma arquivada: reative a turma para criar ou editar tarefas.</p>}
      {criando && <NovaTarefaDialog escopo={escopo} turmaId={turmaId} onClose={() => setCriando(false)} onCriada={(tarefa) => concluir(`Tarefa "${tarefa.titulo}" criada.`)} />}
      {acao?.tipo === 'acompanhar' && <AcompanhamentoTarefaDialog escopo={escopo} turmaId={turmaId} tarefa={acao.tarefa} onClose={() => setAcao(null)} />}
      {acao?.tipo === 'editar' && <EditarTarefaDialog escopo={escopo} turmaId={turmaId} tarefa={acao.tarefa} onClose={() => setAcao(null)} onSalva={() => concluir('Tarefa atualizada.')} />}
      {acao?.tipo === 'cancelar' && <CancelarTarefaDialog escopo={escopo} turmaId={turmaId} tarefa={acao.tarefa} onClose={() => setAcao(null)} onCancelada={() => concluir('Tarefa cancelada.')} />}
    </section>
  );
}
