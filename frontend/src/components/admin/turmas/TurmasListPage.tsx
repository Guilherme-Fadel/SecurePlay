import { useDeferredValue, useState, type ReactNode } from 'react';
import { useOrdenacaoDaGrid, paramsDeOrdenacao } from '@/hooks/useOrdenacaoDaGrid';
import { AppFiltrosCompactos } from '@/components/ui/forms/AppFiltrosCompactos';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { AppSearchInput } from '@/components/ui/forms/AppSearchInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AdminListToolbar, AdminPageHeader } from '@/components/admin/AdminListLayout';
import { AdminDataGrid, type AdminDataGridColumn } from '@/components/admin/console/AdminDataGrid';
import { AdminGridPagination } from '@/components/admin/console/AdminGridPagination';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { formatarAbertura } from '@/lib/brasiliaTime';
import { listarTurmas, listarTurmasPlataforma, minhasTurmas, type FiltrosTurmas, type TurmaDaPlataforma, type TurmaResumo } from '@/services/turmas';
import { anosLetivos, podeEstrutura, rotaTurma, type EscopoTurmas } from './turmaUi';
import './turmas.css';

/** Plataforma em /admin/turmas: escola escolhida no filtro (ou todas) e o próprio filtro, para a barra da grade. */
export interface TurmasPlataforma {
  empresaId?: number;
  filtroEmpresa: ReactNode;
}

function colunas(escopo: EscopoTurmas, abrir: (turma: TurmaResumo) => void, plataforma?: TurmasPlataforma): AdminDataGridColumn<TurmaResumo>[] {
  // Com todas as escolas na grade, a coluna Escola diz de onde é cada turma.
  const comEscola = Boolean(plataforma) && !plataforma?.empresaId;
  return [
    { key: 'nome', label: 'Turma', ordenar: 'texto', valorOrdenacao: (turma) => turma.nome, render: (turma) => <button type="button" className="turma-link" onClick={() => abrir(turma)}>{turma.nome}</button> },
    ...(comEscola ? [{ key: 'escola', label: 'Escola', ordenar: 'texto' as const, render: (turma: TurmaResumo) => (turma as TurmaDaPlataforma).empresa_nome || `Empresa #${turma.empresa_id}` }] : []),
    { key: 'ano', label: 'Ano letivo', width: 'minmax(80px, max-content)', ordenar: 'numero', valorOrdenacao: (turma) => turma.ano_letivo, render: (turma) => turma.ano_letivo },
    ...(escopo.gestao ? [{ key: 'professores', label: 'Professores', width: 'minmax(80px, max-content)', ordenar: 'numero' as const, valorOrdenacao: (turma: TurmaResumo) => turma.professores, render: (turma: TurmaResumo) => turma.professores }] : []),
    { key: 'alunos', label: 'Alunos', width: 'minmax(72px, max-content)', ordenar: 'numero', valorOrdenacao: (turma) => turma.alunos, render: (turma) => turma.alunos },
    { key: 'proxima', label: 'Próxima abertura', ordenar: 'data', valorOrdenacao: (turma) => turma.proxima_abertura, render: (turma) => (turma.proxima_abertura ? formatarAbertura(turma.proxima_abertura) : '—') },
    { key: 'situacao', label: 'Situação', width: 'minmax(96px, max-content)', ordenar: 'texto', valorOrdenacao: (turma) => (turma.ativa ? 'Ativa' : 'Arquivada'), render: (turma) => <span className={`turma-status ${turma.ativa ? 'is-active' : 'is-archived'}`}>{turma.ativa ? 'Ativa' : 'Arquivada'}</span> },
  ];
}

const DESCRICAO_ESCOLA = 'Organize as turmas da escola, vincule professores e alunos. A jornada e as aberturas de aula ficam dentro de cada turma.';
const DESCRICAO_PLATAFORMA = 'Turmas de todas as escolas. Filtre por empresa para organizar as turmas de uma escola; a jornada e as aberturas de aula ficam dentro de cada turma.';

/** Na plataforma a turma nasce numa escola: sem escola no filtro, o botão explica o que falta. */
function NovaTurma({ escopo, plataforma }: { escopo: EscopoTurmas; plataforma?: TurmasPlataforma }) {
  const destino = !plataforma ? `${rotaTurma(escopo)}/nova` : plataforma.empresaId ? `/admin/empresas/${plataforma.empresaId}/turmas/nova` : null;
  if (!destino) return <AppButton disabled title="Escolha a escola no filtro para criar a turma nela."><Plus size={16} aria-hidden="true" />Nova turma</AppButton>;
  return <Link className="admin-console-primary-link" to={destino}><Plus size={16} aria-hidden="true" />Nova turma</Link>;
}

// Na plataforma a chave fica em admin:platform:records: qualquer alteração de turma, em qualquer escola, já invalida esse prefixo.
function chaveTurmas(filtros: FiltrosTurmas, escopo: EscopoTurmas, plataforma?: TurmasPlataforma) {
  return plataforma ? `admin:platform:records:classes:${JSON.stringify({ ...filtros, empresa_id: plataforma.empresaId })}` : adminQueryKey('classes', escopo.empresaId, filtros);
}

function mensagemVazia(busca: string, ano: string, situacao: string) {
  return busca || ano || situacao !== 'ativa' ? 'Nenhuma turma corresponde aos filtros.' : 'Nenhuma turma cadastrada ainda.';
}

function buscarTurmas(filtros: FiltrosTurmas, escopo: EscopoTurmas, plataforma?: TurmasPlataforma) {
  return plataforma ? listarTurmasPlataforma({ ...filtros, empresa_id: plataforma.empresaId }) : listarTurmas(filtros, escopo.empresaId);
}

/** Turmas da escola para admin e plataforma, com busca, filtros e paginação. Com `plataforma`, lista todas as
 * escolas (ou a do filtro) e cada turma abre no contexto da própria escola. */
function TurmasDaEscola({ escopo, plataforma }: { escopo: EscopoTurmas; plataforma?: TurmasPlataforma }) {
  const navigate = useNavigate();
  const [busca, setBusca] = useState('');
  const buscaAdiada = useDeferredValue(busca);
  const [ano, setAno] = useState('');
  const [situacao, setSituacao] = useState<'ativa' | 'arquivada' | ''>('ativa');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [ordenacao, setOrdenacao] = useOrdenacaoDaGrid(`turmas:${plataforma ? 'plataforma' : escopo.empresaId ?? 'escola'}:ordem`);
  const filtros = {
    page,
    pageSize,
    ...paramsDeOrdenacao(ordenacao),
    busca: buscaAdiada.trim() || undefined,
    ano_letivo: ano ? Number(ano) : undefined,
    situacao: situacao || undefined,
  };
  const query = useCachedQuery(chaveTurmas(filtros, escopo, plataforma), () => buscarTurmas(filtros, escopo, plataforma), { keepPreviousDataOnInvalidate: true });
  const resultado = query.data ?? { items: [], page: 1, pageSize, total: 0, totalPages: 0 };
  const abrir = (turma: TurmaResumo) => navigate(plataforma ? `/admin/empresas/${turma.empresa_id}/turmas/${turma.id}/jornada` : rotaTurma(escopo, turma.id, 'jornada'));
  return (
    <div className="admin-users-content">
      <AdminPageHeader title="Turmas" description={plataforma ? DESCRICAO_PLATAFORMA : DESCRICAO_ESCOLA} />
      <AdminDataGrid
        columns={colunas(escopo, abrir, plataforma)}
        rows={resultado.items}
        rowKey={(turma) => turma.id}
        onOpenRow={abrir}
        ordenacao={ordenacao}
        onOrdenacaoChange={(proxima) => { setOrdenacao(proxima); setPage(1); }}
        loading={query.loading}
        error={query.error ? 'Não foi possível carregar as turmas.' : undefined}
        onRetry={query.refetch}
        empty={mensagemVazia(busca, ano, situacao)}
        toolbar={<AdminListToolbar actions={podeEstrutura(escopo) ? <NovaTurma escopo={escopo} plataforma={plataforma} /> : undefined}>
          <AppSearchInput label="Buscar turmas" value={busca} onChange={(event) => { setBusca(event.target.value); setPage(1); }} placeholder="Buscar pelo nome da turma" />
          <AppFiltrosCompactos ativos={(plataforma?.empresaId ? 1 : 0) + (ano ? 1 : 0) + (situacao !== 'ativa' ? 1 : 0)} onLimpar={() => { setAno(''); setSituacao('ativa'); setPage(1); }}>
            {plataforma?.filtroEmpresa}
            <AppSelect aria-label="Filtrar por ano letivo" value={ano} onChange={(event) => { setAno(event.target.value); setPage(1); }}>
              <option value="">Todos os anos</option>
              {anosLetivos().map((item) => <option key={item} value={String(item)}>{item}</option>)}
            </AppSelect>
            <AppSelect aria-label="Filtrar por situação" value={situacao} onChange={(event) => { setSituacao(event.target.value as typeof situacao); setPage(1); }}>
              <option value="ativa">Ativas</option>
              <option value="arquivada">Arquivadas</option>
              <option value="">Todas</option>
            </AppSelect>
          </AppFiltrosCompactos>
        </AdminListToolbar>}
        footer={!query.loading && !query.error ? <AdminGridPagination page={page} pageSize={pageSize} total={resultado.total} totalPages={resultado.totalPages} ariaLabel="Paginação de turmas" onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} /> : null}
      />
    </div>
  );
}

/** Turmas do professor; com uma só, abre direto a jornada dela. */
function MinhasTurmas({ escopo }: { escopo: EscopoTurmas }) {
  const navigate = useNavigate();
  const query = useCachedQuery(adminQueryKey('classes', undefined, { minhas: true }), minhasTurmas);
  const turmas = query.data ?? [];
  if (!query.loading && !query.error && turmas.length === 1) return <Navigate to={rotaTurma(escopo, turmas[0].id, 'jornada')} replace />;
  const abrir = (turma: TurmaResumo) => navigate(rotaTurma(escopo, turma.id, 'jornada'));
  return (
    <div className="admin-users-content">
      <AdminPageHeader title="Minhas turmas" description="Escolha a turma para abrir aulas, agendar aberturas e ver os alunos." />
      <AdminDataGrid
        columns={colunas(escopo, abrir)}
        rows={turmas}
        rowKey={(turma) => turma.id}
        onOpenRow={abrir}
        loading={query.loading}
        error={query.error ? 'Não foi possível carregar suas turmas.' : undefined}
        onRetry={query.refetch}
        empty="Você ainda não está em nenhuma turma. Peça ao administrador da escola para vincular você."
      />
    </div>
  );
}

export function TurmasListPage({ escopo, plataforma }: { escopo: EscopoTurmas; plataforma?: TurmasPlataforma }) {
  return escopo.gestao ? <TurmasDaEscola escopo={escopo} plataforma={plataforma} /> : <MinhasTurmas escopo={escopo} />;
}
