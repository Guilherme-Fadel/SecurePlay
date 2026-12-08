import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ChevronRight, LogOut, Moon, Sun, Plus, ArrowLeft, Menu, X, GraduationCap } from 'lucide-react';
import { NotificationsMenu } from '@/components/shared/layout/header/NotificationsMenu';
import { PageTransition } from '@/components/shared/PageTransition';
import { useTheme } from '@/contexts/ThemeContext';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useEmpresaTema } from '@/hooks/useEmpresaTema';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { logoutUser } from '@/services/login/logout';
import { AdminActionGuardProvider, useAdminGuardedAction } from '@/hooks/useAdminUnsavedChanges';
import { CompanyManagementTab } from '@/components/admin/CompanyManagementTab';
import { getTema, type EmpresaAdministravel } from '@/services/admin';
import { AdminOverviewTab } from '@/components/admin/AdminOverviewTab';
import { AuditTab } from '@/components/admin/AuditTab';
import { UserManagementTab } from '@/components/admin/UserManagementTab';
import { PendingNicknamesTab } from '@/components/admin/PendingNicknamesTab';
import { InvitationManagementTab } from '@/components/admin/InvitationManagementTab';
import { SchoolPilotManagementTab } from '@/components/admin/SchoolPilotManagementTab';
import { AdminConsoleSettings, type AdminConsoleSettingsKind } from '@/components/admin/console/AdminConsoleSettings';
import { hasAdminConsoleAccess, resolveAdminConsoleScope, adminConsolePath, resolveConsolePage, initialAuthenticatedPath } from '@/components/admin/console/consoleNavigation';
import { TurmasPage } from '@/components/admin/turmas/TurmasPage';
import { PlanosPage } from '@/components/admin/planos/PlanosPage';
import { PlanoPage } from '@/components/admin/planos/PlanoPage';
import { permissoesDeTurma } from '@/components/admin/turmas/turmaUi';
import { TurmasListPage } from '@/components/admin/turmas/TurmasListPage';
import { JogosPage } from '@/components/admin/jogos/JogosPage';
import { BnccPage } from '@/components/admin/bncc/BnccPage';
import { CollectiblesPage } from '@/components/admin/collectibles/CollectiblesPage';
import { AchievementsPage } from '@/components/admin/achievements/AchievementsPage';
import { AulasPage } from '@/components/admin/aulas/AulasPage';
import { RelatorioEscolaPage } from '@/components/admin/relatorios/RelatorioEscolaPage';
import { SaudeSistemaPage } from '@/components/admin/saude/SaudeSistemaPage';
import { MinhaContaPage } from '@/components/admin/conta/MinhaContaPage';
import { PlatformCompanyFilter } from '@/components/admin/console/PlatformCompanyFilter';
import { PlatformRecordsTab } from '@/components/admin/console/PlatformRecordsTab';
import { CompanyRegistryTab } from '@/components/admin/console/CompanyRegistryTab';
import { CompanyEditorTabs } from '@/components/admin/console/CompanyEditorTabs';
import { AdminConsoleSidebar } from '@/components/admin/console/AdminConsoleSidebar';
import { adminBreadcrumbs } from '@/components/admin/console/adminBreadcrumbs';
import { paths } from '@/lib/appPaths';
import { platformPageCompanyId, platformResources, platformSectionPath } from '@/components/admin/console/platformNavigation';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import './admin-users.css';
import '@/styles/app-ui.css';
import '@/components/admin/admin-shared.css';
import './admin-console.css';

export default function AdminConsole() {
  const { user, clearSession } = useCurrentUser();
  const location = useLocation();

  if (!hasAdminConsoleAccess(user)) return <Navigate to={paths.inicio()} replace state={{ from: location }} />;
  const scope = user ? resolveAdminConsoleScope(user) : null;
  if (!scope) return <Navigate to={paths.inicio()} replace />;
  if (location.pathname === '/admin' || location.pathname === '/admin/') {
    return <Navigate to={initialAuthenticatedPath(user)} replace />;
  }

  const signOut = async () => {
    try {
      await logoutUser();
    } finally {
      clearSession();
      window.location.assign('/login');
    }
  };

  return (
    <PageTransition>
        <AdminActionGuardProvider><AdminConsoleFrame onSignOut={signOut} scope={scope} /></AdminActionGuardProvider>
    </PageTransition>
  );
}

function AdminConsoleFrame({ onSignOut, scope }: { onSignOut: () => Promise<void>; scope: NonNullable<ReturnType<typeof resolveAdminConsoleScope>> }) {
  const { user } = useCurrentUser();
  const location = useLocation();
  useEmpresaTema();

  const isOverview = resolveConsolePage(location.pathname).id === 'overview';
  const sidebarKey = `admin-sidebar-collapsed:${user?.userId}`;
  const [sidebarPreference, setSidebarPreference] = useState<boolean | null>(() => {
    try { const saved = localStorage.getItem(sidebarKey); return saved === 'true' ? true : saved === 'false' ? false : null; } catch { return null; }
  });
  const collapsed = scope.kind === 'platform' && (sidebarPreference ?? !isOverview);
  const toggleSidebar = () => {
    const next = !collapsed; setSidebarPreference(next);
    try { localStorage.setItem(sidebarKey, String(next)); } catch { /* Optional preference. */ }
  };
  const menuRef = useRef<HTMLDialogElement>(null);
  useEffect(() => { menuRef.current?.close(); }, [location.pathname]);
  // No celular as abas rolam na horizontal: a aba aberta precisa aparecer, não ficar escondida à direita.
  useEffect(() => {
    const mostrarAbaAtual = () => document.querySelectorAll<HTMLElement>('.admin-company-editor-tabs').forEach((nav) => {
      const atual = nav.querySelector<HTMLElement>('[aria-current="page"], [aria-selected="true"]');
      if (!atual || nav.scrollWidth <= nav.clientWidth) return;
      const inicio = atual.offsetLeft - nav.offsetLeft;
      if (inicio < nav.scrollLeft || inicio + atual.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = Math.max(0, inicio - 16);
    });
    const timers = [60, 700].map((ms) => window.setTimeout(mostrarAbaAtual, ms));
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [location.pathname]);
  const companyId = scope.kind === 'platform' ? getCompanyIdFromPath(location.pathname) : null;
  const page = resolveConsolePage(location.pathname);
  useEffect(() => {
    document.documentElement.dataset.adminConsole = 'true';
    return () => { delete document.documentElement.dataset.adminConsole; };
  }, []);

  return (
    <div className={`admin-console${collapsed ? ' is-sidebar-collapsed' : ''}`}>
      <div className="admin-console-desktop-navigation"><AdminConsoleSidebar scope={scope} collapsed={collapsed} onToggle={scope.kind === 'platform' ? toggleSidebar : undefined} /></div>
      <dialog ref={menuRef} className="admin-console-mobile-navigation" aria-label="Menu administrativo" onClick={(event) => { if (event.target === event.currentTarget) menuRef.current?.close(); }}>
        <button type="button" className="admin-console-icon-button admin-console-close-menu" autoFocus aria-label="Fechar menu" onClick={() => menuRef.current?.close()}><X size={18} /></button>
        <AdminConsoleSidebar scope={scope} />
      </dialog>

      <div className="admin-console-main">
        <header className="admin-console-topbar">
          <button type="button" className="admin-console-icon-button admin-console-open-menu" aria-label="Abrir menu administrativo" aria-haspopup="dialog" onClick={() => menuRef.current?.showModal()}><Menu size={18} /></button>
          <AdminConsoleBreadcrumb platform={scope.kind === 'platform'} />
          <AdminConsoleAccount name={user?.nickname || user?.name || 'Administrador'} somenteLeitura={scope.kind === 'platform' && scope.somenteLeitura === true} onSignOut={onSignOut} />
        </header>

        <main className={`admin-console-content${page.list ? ' is-list-page' : ''}`}>
          <AdminConsoleRoute isOverview={isOverview} scope={scope} companyId={companyId} />
        </main>
      </div>
    </div>
  );
}

function ConsoleBackLink({ to, state }: { to: string; label: string; state?: { selectedId?: number } }) {
  return <Link className="admin-console-back-link" to={to} state={state} aria-label="Voltar"><ArrowLeft size={15} /><span>Voltar</span></Link>;
}

function AdminConsoleBreadcrumb({ platform }: { platform: boolean }) {
  const location = useLocation();
  const items = adminBreadcrumbs(location.pathname, platform, location.state?.returnTo);
  return <nav className="admin-console-breadcrumb" aria-label="Caminho da página"><ol>{items.map((item, index) => <li key={`${item.label}:${index}`}>{index > 0 && <ChevronRight size={14} aria-hidden="true" />}{item.to ? <Link to={item.to}>{item.label}</Link> : <span className="admin-console-breadcrumb-title" aria-current="page">{item.label}</span>}</li>)}</ol></nav>;
}

function getCompanyIdFromPath(pathname: string): number | null {
  const match = pathname.match(/^\/admin\/empresas\/(\d+)(?:\/|$)/);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function AdminConsolePage({ isOverview, scope, companyId }: { isOverview: boolean; scope: NonNullable<ReturnType<typeof resolveAdminConsoleScope>>; companyId: number | null }) {
  const location = useLocation();
  const navigate = useNavigate();
  const isPlatform = scope.kind === 'platform';
  // A7: suporte vê o console da plataforma sem o conteúdo (só de edição) e sem formulários de criação.
  const somenteLeitura = scope.kind === 'platform' && scope.somenteLeitura === true;
  const pageId = resolveConsolePage(location.pathname).id;
  const turmaPage = ['classes', 'new-class', 'class-detail'].includes(pageId);
  // Planos (P6): biblioteca da escola; professor, coordenação e direção. A plataforma não escreve planos.
  if (['plans', 'plan-detail'].includes(pageId) && !location.pathname.startsWith('/admin/empresas')) return scope.kind === 'platform'
    ? <section className="admin-console-unavailable" role="alert"><h1>Acesso indisponível</h1><p>Os planos são escritos pelos professores e pela gestão de cada escola.</p><Link to="/admin/inicio">Voltar</Link></section>
    : pageId === 'plans' ? <PlanosPage gestao={scope.kind === 'company'} /> : <PlanoPage />;
  // Professor: só as próprias turmas; qualquer outra rota volta para elas.
  if (scope.kind === 'teacher') return turmaPage && !location.pathname.startsWith('/admin/empresas') ? <TurmasPage escopo={{ base: '/admin', gestao: false }} /> : <Navigate to="/admin/turmas" replace />;
  // Coordenação: todas as turmas da escola (sem estrutura nem gestão de alunos); pessoas e configurações são da direção.
  if (scope.kind === 'company' && scope.coordenacao) return turmaPage && !location.pathname.startsWith('/admin/empresas') ? <TurmasPage escopo={{ base: '/admin', gestao: true, ...permissoesDeTurma('coordinator') }} /> : <Navigate to="/admin/turmas" replace />;
  if (somenteLeitura && (['collectibles', 'achievements', 'game-content', 'bncc', 'lessons', 'modules', 'new-module', 'module-detail', 'lesson-editor', 'new-company', 'new-pilot', 'new-invitation', 'new-class'].includes(pageId) || location.pathname.endsWith('/pessoas/convites/novo'))) return <section className="admin-console-unavailable" role="alert"><h1>Acesso somente leitura</h1><p>Esta conta consulta o console sem criar nem alterar registros.</p><Link to="/admin/inicio">Voltar</Link></section>;
  // Colecionáveis e conquistas são da plataforma; o backend também exige platform_admin. A própria página abre os formulários de item e de kit.
  if (['collectibles', 'achievements'].includes(resolveConsolePage(location.pathname).id)) return isPlatform && companyId === null && !location.pathname.startsWith('/admin/empresas') ? (resolveConsolePage(location.pathname).id === 'achievements' ? <AchievementsPage /> : <CollectiblesPage />) : <section className="admin-console-unavailable" role="alert"><h1>Acesso indisponível</h1><p>Colecionáveis e conquistas são geridos pela plataforma.</p><Link to="/admin/inicio">Voltar</Link></section>;
  // Conteúdo dos jogos: da plataforma; o backend também exige platform_admin.
  if (resolveConsolePage(location.pathname).id === 'game-content') return isPlatform && companyId === null && !location.pathname.startsWith('/admin/empresas') ? <JogosPage /> : <section className="admin-console-unavailable" role="alert"><h1>Acesso indisponível</h1><p>O conteúdo dos jogos é gerido pela plataforma.</p><Link to="/admin/inicio">Voltar</Link></section>;
  // Catálogo da BNCC: conteúdo da plataforma; o backend também exige platform_admin.
  if (resolveConsolePage(location.pathname).id === 'bncc') return isPlatform && companyId === null && !location.pathname.startsWith('/admin/empresas') ? <BnccPage /> : <section className="admin-console-unavailable" role="alert"><h1>Acesso indisponível</h1><p>O catálogo da BNCC é gerido pela plataforma.</p><Link to="/admin/inicio">Voltar</Link></section>;
  // Construtor de aulas: conteúdo da plataforma; o backend também exige platform_admin.
  if (['lessons', 'modules', 'new-module', 'module-detail', 'lesson-editor'].includes(resolveConsolePage(location.pathname).id)) return isPlatform && companyId === null && !location.pathname.startsWith('/admin/empresas') ? <AulasPage /> : <section className="admin-console-unavailable" role="alert"><h1>Acesso indisponível</h1><p>Módulos e aulas são geridos pela plataforma.</p><Link to="/admin/inicio">Voltar</Link></section>;
  // Saúde do sistema: da plataforma; o backend também exige platform_admin.
  if (resolveConsolePage(location.pathname).id === 'system-health') return isPlatform && companyId === null && !location.pathname.startsWith('/admin/empresas') ? <SaudeSistemaPage /> : <section className="admin-console-unavailable" role="alert"><h1>Acesso indisponível</h1><p>A saúde do sistema é acompanhada pela plataforma.</p><Link to="/admin/inicio">Voltar</Link></section>;
  if (turmaPage && scope.kind === 'company' && !location.pathname.startsWith('/admin/empresas')) return <TurmasPage escopo={{ base: '/admin', gestao: true }} />;
  if (turmaPage && isPlatform && companyId === null) return <PlatformTurmas somenteLeitura={somenteLeitura} />;
  if (isOverview) return scope.kind === 'company' ? <AdminOverviewTab empresaId={undefined} /> : <AdminOverviewTab platform headerActions={<Link className="admin-console-back-link" to="/admin/empresas">Empresas</Link>} />;
  if (resolveConsolePage(location.pathname).id === 'companies' && isPlatform) return <CompanyRegistryTab />;
  if (resolveConsolePage(location.pathname).id === 'new-company' && isPlatform) return <CompanyManagementTab headerActions={<ConsoleBackLink to="/admin/empresas" label="Cadastro" />} mode="new" consoleMode storageKey="admin-console:platform:companies-new" onEmpresaCriada={() => undefined} onAdministrar={(empresa) => navigate(`/admin/empresas/${empresa.id}/editar`)} />;
  if (scope.kind === 'company' && location.pathname.startsWith('/admin/empresas')) return <section className="admin-console-unavailable" role="alert"><h1>Acesso indisponível</h1><p>Esta rota pertence ao contexto da plataforma.</p><Link to="/admin/inicio">Voltar</Link></section>;
  if (isPlatform && platformSectionPath(resolveConsolePage(location.pathname).id)) return <PlatformWorkspace key={platformSectionPath(resolveConsolePage(location.pathname).id)} companyId={companyId} />;
  if (isPlatform && location.pathname.startsWith('/admin/empresas/') && companyId !== null) return <ResolvedCompany companyId={companyId} />;
  if (isPlatform && location.pathname.startsWith('/admin/empresas/')) return <section className="admin-console-unavailable" role="alert"><h1>Empresa indisponível</h1><Link to="/admin/empresas">Voltar</Link></section>;
  if (scope.kind === 'company' && ['data', 'appearance', 'features'].includes(resolveConsolePage(location.pathname).id)) return <CompanySettingsPage />;
  if (scope.kind === 'company') return <CompanyPeoplePage empresaId={undefined} />;
  return <section className="admin-console-unavailable" role="status"><h1>Esta área ainda não está disponível</h1><p>A navegação será habilitada quando a etapa correspondente for iniciada.</p><Link to={adminConsolePath('overview')}>Voltar</Link></section>;
}

/** Plataforma em /admin/turmas: grade com as turmas de todas as escolas e o filtro de empresa (?empresa=), como em Usuários. */
function PlatformTurmas({ somenteLeitura }: { somenteLeitura: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const bruto = Number(new URLSearchParams(location.search).get('empresa'));
  const empresaId = Number.isSafeInteger(bruto) && bruto > 0 ? bruto : undefined;
  // Sem escola na rota não há turma ou formulário para abrir: volta para a grade.
  if (resolveConsolePage(location.pathname).id !== 'classes') return <Navigate to="/admin/turmas" replace />;
  const filtroEmpresa = <PlatformCompanyFilter empresaId={empresaId} onChange={(id) => navigate(`/admin/turmas${id ? `?empresa=${id}` : ''}`)} compact />;
  return <TurmasListPage key={empresaId ?? 'all'} escopo={{ base: '/admin', gestao: true, ...(somenteLeitura ? permissoesDeTurma('support') : {}) }} plataforma={{ empresaId, filtroEmpresa }} />;
}

function AdminConsoleRoute(props: { isOverview: boolean; scope: NonNullable<ReturnType<typeof resolveAdminConsoleScope>>; companyId: number | null }) {
  const { pathname } = useLocation();
  // Minha conta: preferências da própria pessoa, para qualquer papel do console.
  if (resolveConsolePage(pathname).id === 'account') return <MinhaContaPage />;
  return resolveConsolePage(pathname).id === 'school-report' ? <RelatorioEscolaRota scope={props.scope} companyId={props.companyId} /> : <AdminConsolePage {...props} />;
}

/** Relatório da escola: direção da própria escola, ou plataforma com a escola na rota ou no filtro. Professor não acessa. */
function RelatorioEscolaRota({ scope, companyId }: { scope: NonNullable<ReturnType<typeof resolveAdminConsoleScope>>; companyId: number | null }) {
  const { pathname } = useLocation();
  if (scope.kind === 'teacher') return <Navigate to="/admin/turmas" replace />;
  if (scope.kind === 'company') return pathname.startsWith('/admin/empresas') ? <section className="admin-console-unavailable" role="alert"><h1>Acesso indisponível</h1><p>Esta rota pertence ao contexto da plataforma.</p><Link to="/admin/inicio">Voltar</Link></section> : <RelatorioEscolaPage />;
  return companyId === null ? <PlatformRelatorioEscola /> : <RelatorioEscolaPage key={companyId} plataforma empresaId={companyId} />;
}

/** Plataforma em /admin/relatorios/escola: escolhe a escola no filtro (?empresa=), como em Turmas. */
function PlatformRelatorioEscola() {
  const location = useLocation();
  const navigate = useNavigate();
  const bruto = Number(new URLSearchParams(location.search).get('empresa'));
  const empresaId = Number.isSafeInteger(bruto) && bruto > 0 ? bruto : undefined;
  const filtroEmpresa = <PlatformCompanyFilter empresaId={empresaId} allowAll={false} onChange={(id) => navigate(`/admin/relatorios/escola${id ? `?empresa=${id}` : ''}`)} compact />;
  return <RelatorioEscolaPage key={empresaId ?? 'nenhuma'} plataforma empresaId={empresaId} filtroEmpresa={filtroEmpresa} />;
}

function ResolvedCompany({ companyId }: { companyId: number }) {
  const { data: theme, loading, error, refetch } = useCachedQuery(adminQueryKey('theme', companyId), () => getTema(companyId), { keepPreviousDataOnInvalidate: true });
  const company = theme ? { ...theme, id: companyId } : null;
  if (loading) return <LoadingIndicator layout="page" label="Carregando empresa" />;
  if (!company) return <section className="admin-console-unavailable" role="alert"><h1>Empresa indisponível</h1><p>{error ? 'Não foi possível carregar as empresas.' : 'Esta empresa não está disponível no contexto atual.'}</p>{error && <button type="button" onClick={refetch}>Tentar novamente</button>}<Link to="/admin/empresas">Voltar</Link></section>;
  return <>{error && <p role="alert">Não foi possível atualizar os dados da empresa. <button type="button" onClick={refetch}>Tentar novamente</button></p>}<ConsoleCompanyPage key={companyId} empresa={company} /></>;
}

function PlatformWorkspace({ companyId }: { companyId: number | null }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const requestAction = useAdminGuardedAction();
  const page = resolveConsolePage(location.pathname);
  const sectionPath = platformSectionPath(page.id) ?? '/admin/inicio';
  const storageKey = `platform-company:${user?.userId}:${sectionPath}`;
  const params = new URLSearchParams(location.search);
  let empresaId: number | undefined;
  let invalid = false;
  let savedCompany: string | null = null;
  try { savedCompany = sessionStorage.getItem(storageKey); } catch { /* Optional preference. */ }
  try {
    empresaId = platformPageCompanyId(page.id, companyId, params.has('empresa') ? params.get('empresa') : savedCompany);
  } catch { invalid = true; }
  useEffect(() => { if (!invalid && !['edit-user', 'edit-pilot', 'edit-company'].includes(page.id)) { try { sessionStorage.setItem(storageKey, empresaId ? String(empresaId) : ''); } catch { /* Optional preference. */ } } }, [empresaId, invalid, storageKey, page.id]);
  const resource = platformResources[page.id];
  const editor = !resource;
  const company = useCachedQuery(adminQueryKey('theme', empresaId), () => getTema(empresaId), { enabled: Boolean(empresaId) && editor && !['data', 'edit-company', 'new-pilot', 'new-invitation'].includes(page.id) });
  const listUrl = `${sectionPath}?empresa=${empresaId ?? ''}`;
  const returnUrl = typeof location.state?.returnTo === 'string' && location.state.returnTo.startsWith('/admin/') ? location.state.returnTo : listUrl;
  const changeCompany = (id?: number) => requestAction(() => {
    const currentPath = location.pathname.replace(/^\/admin\/empresas\/\d+(?=\/)/, '/admin');
    const targetPath = page.id === 'edit-user' || page.id === 'edit-pilot' ? sectionPath : currentPath;
    navigate(`${targetPath}?empresa=${id ?? ''}`);
  });
  let content;
  if (invalid) content = <section className="admin-console-unavailable" role="alert"><h1>Empresa inválida</h1><p>Escolha uma empresa válida no filtro.</p></section>;
  else if (resource) content = <PlatformRecordsTab key={`${resource}:${empresaId ?? 'all'}`} resource={resource} empresaId={empresaId} companyFilter={<PlatformCompanyFilter empresaId={empresaId} onChange={changeCompany} compact />} />;
  else if (page.id === 'new-pilot') content = <SchoolPilotManagementTab empresaId={empresaId} selectCompany headerActions={<ConsoleBackLink to={returnUrl} label="Pilotos escolares" />} />;
  else if (page.id === 'new-invitation') content = <InvitationManagementTab empresaId={empresaId} selectCompany podeCriarAdministrador mode="new" consoleMode headerActions={<ConsoleBackLink to={listUrl} label="Convites" />} />;
  else if (!empresaId && page.id === 'edit-user') content = <CompanyPeoplePage />;
  else if (!empresaId && ['appearance', 'features', 'data'].includes(page.id)) content = <Navigate to="/admin/empresas" replace />;
  else if (!empresaId) content = <section className="admin-console-unavailable"><h1>{page.title}</h1><p>Selecione uma empresa no filtro acima para {page.id.startsWith('new-') ? 'criar o registro' : 'abrir as configurações'}.</p></section>;
  else if (['data', 'edit-company', 'appearance', 'features'].includes(page.id)) content = <CompanySettingsPage empresaId={empresaId} />;
  else if (company.loading) content = <LoadingIndicator layout="page" label="Carregando empresa" />;
  else if (company.error || !company.data) content = <section className="admin-console-unavailable" role="alert"><h1>Empresa indisponível</h1><button type="button" onClick={company.refetch}>Tentar novamente</button></section>;
  else if (page.id === 'edit-user') content = <CompanyPeoplePage empresaId={empresaId} />;
  else if (page.id === 'edit-pilot') content = <SchoolPilotManagementTab key={empresaId} empresaId={empresaId} empresaNome={company.data.nome} headerActions={<ConsoleBackLink to={returnUrl} label="Pilotos escolares" />} />;
  else content = <CompanySettingsPage empresaId={empresaId} />;
  const fixedRecord = page.id === 'edit-user' || (Boolean(empresaId) && ['data', 'edit-company', 'appearance', 'features', 'edit-pilot'].includes(page.id));
  return <div className="admin-platform-workspace">{!['new-pilot', 'new-invitation'].includes(page.id) && ((editor && !fixedRecord) || invalid) && <div className="admin-platform-filter-bar"><PlatformCompanyFilter empresaId={empresaId} onChange={changeCompany} allowAll={!editor} /><span>{user?.role === 'support' ? 'Consulta da empresa selecionada' : 'Alterações aplicadas somente à empresa selecionada'}</span></div>}{content}</div>;
}

function ConsoleCompanyPage({ empresa }: { empresa: EmpresaAdministravel }) {
  const location = useLocation();
  const { user } = useCurrentUser();
  const somenteLeitura = user?.role === 'support';
  const empresaId = empresa.id;
  const path = location.pathname.replace(/\/+$/, '');
  const page = resolveConsolePage(path);
  if (['data', 'appearance', 'features'].includes(page.id)) return <CompanySettingsPage empresaId={empresaId} />;
  if (['classes', 'new-class', 'class-detail'].includes(page.id)) return <TurmasPage key={empresaId} escopo={{ empresaId, base: `/admin/empresas/${empresaId}`, gestao: true, ...permissoesDeTurma(user?.role) }} />;
  if (page.id === 'audit-settings' || page.id === 'audit-events') return <AuditTab empresaId={empresaId} empresaNome={empresa.nome} view={page.id === 'audit-events' ? 'events' : 'settings'} />;
  if (['pilots', 'new-pilot', 'edit-pilot'].includes(page.id)) return <SchoolPilotManagementTab key={empresaId} empresaId={empresaId} empresaNome={empresa.nome} headerActions={page.id !== 'pilots' ? <ConsoleBackLink to={`/admin/empresas/${empresaId}/operacao/pilotos`} label="Pilotos escolares" /> : undefined} />;
  if (page.id === 'edit-user' || path.endsWith('/pessoas/usuarios') || path.endsWith('/pessoas')) return <CompanyPeoplePage empresaId={empresaId} />;
  if (path.endsWith('/pessoas/apelidos')) return <PendingNicknamesTab empresaId={empresaId} consoleMode />;
  if (path.endsWith('/pessoas/convites/novo')) return <InvitationManagementTab empresaId={empresaId} podeCriarAdministrador headerActions={<ConsoleBackLink to={`/admin/empresas/${empresaId}/pessoas/convites`} label="Convites" />} mode="new" consoleMode />;
  if (path.endsWith('/pessoas/convites')) return <InvitationManagementTab empresaId={empresaId} podeCriarAdministrador headerActions={somenteLeitura ? undefined : <Link className="admin-console-primary-link" to={`/admin/empresas/${empresaId}/pessoas/convites/novo`}><Plus size={16} /> Novo</Link>} mode="list" consoleMode />;
  if (page.id === 'summary') return <AdminOverviewTab empresaId={empresa.id} empresaNome={empresa.nome} title={empresa.nome} headerActions={<><Link className="admin-console-back-link" to={`/admin/empresas/${empresa.id}/pessoas/usuarios`}>Pessoas</Link><Link className="admin-console-back-link" to={`/admin/empresas/${empresa.id}/configuracoes/dados`}>Configurações</Link><ConsoleBackLink to="/admin/empresas" label="Trocar empresa" /></>} />;
  return <section className="admin-console-unavailable" role="status"><h1>Área indisponível</h1><Link to={`/admin/empresas/${empresa.id}/resumo`}>Voltar</Link></section>;
}

function CompanySettingsPage({ empresaId }: { empresaId?: number }) {
  const { user } = useCurrentUser();
  const path = useLocation().pathname.replace(/\/+$/, '');
  const kind: AdminConsoleSettingsKind = path.endsWith('/aparencia') ? 'appearance' : path.endsWith('/funcionalidades') ? 'features' : 'data';
  if ((user?.role === 'platform_admin' || user?.role === 'support') && empresaId) return <CompanyEditorTabs key={empresaId} empresaId={empresaId} fallbackTab={kind} />;
  return <AdminConsoleSettings key={`${empresaId ?? 'session'}:${kind}`} kind={kind} empresaId={empresaId} />;
}

function CompanyPeoplePage({ empresaId }: { empresaId?: number }) {
  const location = useLocation();
  const path = location.pathname.replace(/\/+$/, '');
  const userMatch = path.match(/\/pessoas\/usuarios\/([1-9]\d*)\/editar$/);
  if (userMatch && Number.isSafeInteger(Number(userMatch[1]))) return <UserManagementTab key={`user-${empresaId ?? 'company'}-${userMatch[1]}`} empresaId={empresaId} usuarioId={Number(userMatch[1])} consoleMode />;
  if (path.endsWith('/pessoas/apelidos')) return <PendingNicknamesTab empresaId={empresaId} consoleMode />;
  if (path.endsWith('/pessoas/convites/novo')) return <InvitationManagementTab headerActions={<ConsoleBackLink to={"/admin/pessoas/convites"} label="Convites" />} mode="new" consoleMode />;
  if (path.endsWith('/pessoas/convites')) return <InvitationManagementTab headerActions={<Link className="admin-console-primary-link" to={"/admin/pessoas/convites/novo"}><Plus size={16} /> Novo</Link>} mode="list" consoleMode />;
  if (path.endsWith('/pessoas/usuarios') || path.endsWith('/pessoas')) return <UserManagementTab empresaId={empresaId} consoleMode />;
  return <section className="admin-console-unavailable"><h1>Pessoas</h1><p>Escolha uma lista no menu.</p></section>;
}

function AdminConsoleAccount({ name, somenteLeitura = false, onSignOut }: { name: string; somenteLeitura?: boolean; onSignOut: () => Promise<void> }) {
  const { theme, toggleTheme } = useTheme();
  const requestAction = useAdminGuardedAction();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const closeNotifications = useCallback(() => setNotificationsOpen(false), []);
  return (
    <div className="admin-console-account">
      {somenteLeitura && <span className="admin-console-readonly" role="note">Acesso somente leitura</span>}
      <Link className="admin-console-account-name" to="/admin/conta" title="Minha conta">{name}</Link>
      <Link className="admin-console-learning-link" to={paths.inicio()} aria-label="Abrir ambiente de aprendizagem" title="Abrir ambiente de aprendizagem"><GraduationCap size={17} aria-hidden="true" /><span>Home do aluno</span></Link>
      <NotificationsMenu variant="console" open={notificationsOpen} onToggle={() => setNotificationsOpen((value) => !value)} onClose={closeNotifications} />
      <button type="button" className="admin-console-icon-button" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'} title={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}>
        {theme === 'dark' ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
      </button>
      <button type="button" className="admin-console-signout" aria-label="Sair da conta" onClick={() => requestAction(() => { void onSignOut().catch(() => undefined); })}><LogOut size={16} aria-hidden="true" /><span>Sair</span></button>
    </div>
  );
}
