import { AdminFeedback } from './AdminFeedback';
import { useAdminListFilters } from '@/hooks/useAdminListFilters';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Check, Eye, Pencil, Plus, Trash2, X } from 'lucide-react';
import { AdminDataGrid, type AdminDataGridColumn, type OrdenacaoGrid } from './AdminDataGrid';
import { AdminListToolbar, AdminPageHeader } from '../AdminListLayout';
import { AdminGridPagination } from './AdminGridPagination';
import { AppSearchInput } from '@/components/ui/forms/AppSearchInput';
import { AppFiltrosCompactos } from '@/components/ui/forms/AppFiltrosCompactos';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useSomenteLeitura } from '@/hooks/useSomenteLeitura';
import { rotuloDoPapel } from '@/lib/papeis';
import { listPlatformRecords, type PlatformRecord, type PlatformResource } from '@/services/platformRecords';
import { aprovarApelido, rejeitarApelido, revogarConvite } from '@/services/convites';
import { obterAcessosUsuarios } from '@/services/usuarioAtividade';
import { ExportarPlataforma } from '../ExportarPlataforma';
import { UsuariosLoteBar } from '../usuarios/UsuariosLoteBar';
import { dataHora, quandoRelativo, ultimoAcesso } from '../usuarios/acessoFormat';

const titles: Record<PlatformResource, string> = { users: 'Usuários', nicknames: 'Apelidos pendentes', invitations: 'Convites', 'audit-settings': 'Configurações alteradas', 'audit-events': 'Eventos administrativos', pilots: 'Pilotos escolares' };
const statusLabels: Record<string, string> = { active: 'Ativo', inactive: 'Inativo', revoked: 'Revogado', expired: 'Expirado', used: 'Utilizado', planned: 'Planejado', paused: 'Pausado', completed: 'Concluído', converted: 'Convertido', cancelled: 'Cancelado' };

export function PlatformRecordsTab({ resource, empresaId, companyFilter }: { resource: PlatformResource; empresaId?: number; companyFilter: ReactNode }) {
  const { user } = useCurrentUser();
  // Suporte só consulta: abre os registros, sem aprovar, revogar, exportar, criar nem agir em lote.
  const somenteLeitura = useSomenteLeitura();
  const navigate = useNavigate();
  const location = useLocation();
  const storageKey = `platform-list:${user?.userId}:${resource}:${empresaId ?? 'all'}`;
  const { filters: state, setFilters: setState, search, setSearch, normalizePage } = useAdminListFilters(storageKey);
  const [selectedId, setSelectedId] = useState<number | null>(location.state?.selectedId ?? null);
  const [busy, setBusy] = useState<number | null>(null);
  const [messageError, setMessageError] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [selecionados, setSelecionados] = useState<ReadonlySet<number>>(new Set());
  // A ação em lote vale só para quem está à vista: mudar página, busca, filtro ou empresa limpa a seleção.
  useEffect(() => { setSelecionados(new Set()); }, [state.page, state.pageSize, state.status, state.sort, state.ordenar, state.direcao, search, empresaId]);
  const ordenacao: OrdenacaoGrid | null = state.ordenar && (state.direcao === 'asc' || state.direcao === 'desc') ? { coluna: state.ordenar, direcao: state.direcao } : null;
  const query = useCachedQuery(`admin:platform:records:${resource}:${JSON.stringify({ ...state, empresaId })}`, () => listPlatformRecords(resource, { ...state, empresaId }));
  useEffect(() => { if (query.data) normalizePage(query.data.totalPages); }, [query.data, state.page]);
  const idsDaPagina = resource === 'users' ? (query.data?.items ?? []).map((row) => row.id) : [];
  const acessos = useCachedQuery(`admin:platform:acessos:${idsDaPagina.join(',')}`, () => obterAcessosUsuarios(idsDaPagina, undefined, true), { enabled: idsDaPagina.length > 0 });
  const open = (row: PlatformRecord) => {
    if (!row.empresaId && !(resource === 'users' && row.id === user?.userId)) return;
    const path = resource === 'users' ? `pessoas/usuarios/${row.id}/editar` : resource === 'pilots' ? `operacao/pilotos/${row.id}/editar` : null;
    if (path) navigate(row.empresaId ? `/admin/empresas/${row.empresaId}/${path}` : `/admin/${path}`, { state: { returnTo: location.pathname + location.search, selectedId: row.id } });
  };
  const review = async (row: PlatformRecord, action: 'approve' | 'reject' | 'revoke') => {
    if (!row.empresaId) return;
    if (action === 'revoke' && !window.confirm('Revogar este convite? Ele deixará de permitir novos cadastros.')) return;
    setBusy(row.id); setMessage(null); setMessageError(false);
    try {
      if (action === 'approve') await aprovarApelido(row.id, row.empresaId);
      else if (action === 'reject') await rejeitarApelido(row.id, row.empresaId);
      else await revogarConvite(row.id, row.empresaId);
      setMessage('Alteração concluída.'); query.refetch();
    } catch { setMessageError(true); setMessage('Não foi possível concluir a alteração.'); }
    finally { setBusy(null); }
  };
  const iconAction = (label: string, row: PlatformRecord, icon: ReactNode, action: () => void) => <button type="button" className="admin-grid-icon-action" aria-label={`${label} ${row.title ?? `registro ${row.id}`}`} title={label} disabled={busy !== null || (!row.empresaId && !(resource === 'users' && row.id === user?.userId))} onClick={action}>{icon}</button>;
  const columns: AdminDataGridColumn<PlatformRecord>[] = [];
  if (resource === 'users' || resource === 'pilots') columns.push(somenteLeitura
    ? { key: 'edit', label: 'Abrir', className: 'admin-grid-icon-column', render: (row) => iconAction('Abrir', row, <Eye size={16} />, () => open(row)) }
    : { key: 'edit', label: 'Editar', className: 'admin-grid-icon-column', render: (row) => iconAction('Editar', row, <Pencil size={16} />, () => open(row)) });
  if (resource === 'users' && !somenteLeitura) columns.push({ key: 'selecao', label: '', className: 'admin-grid-icon-column', render: (row) => row.id !== user?.userId && row.role !== 'platform_admin' ? <input type="checkbox" aria-label={`Selecionar ${row.title ?? `registro ${row.id}`}`} checked={selecionados.has(row.id)} onClick={(event) => event.stopPropagation()} onChange={(event) => setSelecionados((atual) => { const proximo = new Set(atual); if (event.target.checked) proximo.add(row.id); else proximo.delete(row.id); return proximo; })} /> : null });
  if (resource === 'users') columns.push(
    { key: 'name', label: 'Nome', width: 'minmax(140px, 1.2fr)', ordenar: 'texto', render: (row) => <><strong>{row.title ?? 'Indisponível'}</strong>{rotuloDoPapel(row.role) && <small>{rotuloDoPapel(row.role)}</small>}</> },
    { key: 'nickname', label: 'Apelido', ordenar: 'texto', render: (row) => row.nickname || '—' },
    { key: 'username', label: 'Usuário de acesso', ordenar: 'texto', render: (row) => row.username || '—' },
    { key: 'email', label: 'E-mail', width: 'minmax(220px, 2fr)', ordenar: 'texto', render: (row) => row.subtitle || 'Sem e-mail' },
  );
  else columns.push({
    key: 'title',
    ordenar: 'texto',
    label: resource === 'nicknames' ? 'Apelido solicitado' : resource === 'invitations' ? 'Destinatário' : resource === 'pilots' ? 'Objetivo' : 'Responsável',
    render: (row) => {
      const title = row.title;
      const subtitle = row.subtitle;
      return <><strong>{title ?? (resource === 'invitations' ? row.registrationMode === 'school_student' ? 'Convite escolar individual' : 'Link aberto para a empresa' : 'Indisponível')}{rotuloDoPapel(row.role) ? ` · ${rotuloDoPapel(row.role)}` : ''}</strong>
        {subtitle && <small>{subtitle}</small>}
        {resource === 'nicknames' && <small>{row.detail}</small>}
        {resource === 'invitations' && row.expiresAt && <small>Expira em {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(new Date(row.expiresAt))} · {row.uses}/{row.maxUses} usos</small>}
      </>;
    },
  });
  columns.push({ key: 'company', label: 'Empresa', ordenar: 'texto', render: (row) => row.empresaNome ?? 'Gestão da plataforma' });
  if (resource === 'users') columns.push({ key: 'level', label: 'Nível', ordenar: 'numero', render: (row) => row.level });
  if (resource === 'users') columns.push({ key: 'acesso', label: 'Último acesso', width: 'minmax(104px, max-content)', ordenar: 'data', render: (row) => {
    const acesso = acessos.data?.[String(row.id)];
    return <span className="admin-user-acesso" title={acesso ? `Último uso: ${dataHora(acesso.ultimoUso)} · Último login: ${dataHora(acesso.ultimoLogin)} · Última atividade: ${dataHora(acesso.ultimaAtividade)}` : undefined}>{acessos.loading && !acesso ? '…' : acessos.error && !acesso ? '—' : quandoRelativo(ultimoAcesso(acesso))}</span>;
  } });
  if (['users', 'invitations', 'pilots'].includes(resource)) columns.push({ key: 'status', label: 'Situação', ordenar: 'texto', render: (row) => <span className={`admin-user-status ${row.status === 'active' ? 'is-active' : 'is-inactive'}`}>{statusLabels[row.status ?? ''] ?? row.status}</span> });
  if (resource.startsWith('audit')) {
    columns.push({ key: 'date', label: 'Data', ordenar: 'data', render: (row) => row.createdAt ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(row.createdAt)) : '—' });
    columns.push({ key: 'detail', label: resource === 'audit-events' ? 'Evento' : 'Alteração', ...(resource === 'audit-events' ? { ordenar: 'texto' as const } : {}), render: (row) => row.detail });
  }
  if (resource === 'nicknames' && !somenteLeitura) {
    columns.push({ key: 'approve', label: 'Aprovar', className: 'admin-grid-icon-column', render: (row) => iconAction('Aprovar apelido', row, <Check size={16} />, () => void review(row, 'approve')) });
    columns.push({ key: 'reject', label: 'Recusar', className: 'admin-grid-icon-column', render: (row) => iconAction('Recusar apelido', row, <X size={16} />, () => void review(row, 'reject')) });
  }
  if (resource === 'invitations' && !somenteLeitura) columns.push({ key: 'revoke', label: 'Revogar', className: 'admin-grid-icon-column', render: (row) => row.status !== 'revoked' ? iconAction('Revogar convite', row, <Trash2 size={16} />, () => void review(row, 'revoke')) : null });
  const newPath = somenteLeitura ? null : resource === 'invitations' || resource === 'users' ? 'pessoas/convites/novo' : resource === 'pilots' ? 'operacao/pilotos/novo' : null;
  return <div className="admin-users-content">
    <AdminPageHeader title={titles[resource]} description="Consulte os registros da plataforma e filtre por empresa." count={query.loading || query.error ? undefined : query.data?.total} countLabel="registros encontrados" />
    {resource === 'users' && !somenteLeitura && selecionados.size > 0 && <UsuariosLoteBar ids={[...selecionados]} plataforma onLimpar={() => setSelecionados(new Set())} onConcluido={(texto) => { setSelecionados(new Set()); setMessageError(false); setMessage(texto); query.refetch(); }} />}
    {message && <AdminFeedback variant={messageError ? 'error' : 'success'}>{message}</AdminFeedback>}
    <AdminDataGrid columns={columns} rows={query.data?.items ?? []} rowKey={(row) => row.id} selectedKey={selectedId} onSelectRow={(row) => setSelectedId(row.id)} onOpenRow={resource === 'users' || resource === 'pilots' ? open : undefined} ordenacao={ordenacao} onOrdenacaoChange={(proxima) => setState((previous) => ({ ...previous, ordenar: proxima.coluna, direcao: proxima.direcao, page: 1 }))} loading={query.loading} error={query.error ? 'Não foi possível carregar os registros.' : undefined} onRetry={query.refetch}
      toolbar={<AdminListToolbar actions={<>{resource === 'users' && !somenteLeitura && <ExportarPlataforma tipo="usuarios" empresaInicial={empresaId} />}{resource === 'audit-events' && !somenteLeitura && <ExportarPlataforma tipo="auditoria" rotulo="Exportar eventos" empresaInicial={empresaId} />}{newPath && <Link className="admin-console-primary-link" to={empresaId ? `/admin/empresas/${empresaId}/${newPath}` : `/admin/${newPath}`}><Plus size={16} />Novo</Link>}</>}><AppSearchInput label="Buscar registros" value={search} placeholder="Buscar registros" onChange={(event) => setSearch(event.target.value)} />
        <AppFiltrosCompactos ativos={(empresaId ? 1 : 0) + (state.status ? 1 : 0) + (state.sort || ordenacao ? 1 : 0)} limparNaLinha={Boolean(search || state.status || state.sort || ordenacao)} onLimpar={() => { setSearch(''); setState((previous) => ({ ...previous, search: '', status: '', sort: '', ordenar: '', direcao: '', page: 1 })); }}>
          {companyFilter}
          {resource === 'users' && <AppSelect aria-label="Filtrar usuários" value={state.status} onChange={(event) => setState((previous) => ({ ...previous, status: event.target.value, page: 1 }))}><option value="">Todos os status</option><option value="active">Ativos</option><option value="inactive">Inativos</option><option value="management">Gerência</option></AppSelect>}
          <AppSelect aria-label="Ordenar registros" value={ordenacao ? 'coluna' : state.sort} onChange={(event) => setState((previous) => ({ ...previous, sort: event.target.value, ordenar: '', direcao: '', page: 1 }))}>{ordenacao && <option value="coluna" hidden>Pela coluna</option>}<option value="">Mais recentes</option><option value="asc">Nome A–Z</option><option value="desc">Nome Z–A</option></AppSelect>
        </AppFiltrosCompactos>
      </AdminListToolbar>}
      footer={<AdminGridPagination page={state.page} pageSize={state.pageSize} total={query.data?.total ?? 0} totalPages={query.data?.totalPages ?? 0} loading={query.loading} onPageChange={(page) => setState((previous) => ({ ...previous, page }))} onPageSizeChange={(pageSize) => setState((previous) => ({ ...previous, pageSize, page: 1 }))} />}
    />
  </div>;
}
