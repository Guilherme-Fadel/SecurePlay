import { useId, useState, type SVGProps } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { BookOpen, Building2, ChevronLeft, ChevronRight, FileText, Gamepad2, Gem, History, LayoutDashboard, Library, MailPlus, Palette, School, ScrollText, UserRoundPen, Users, type LucideIcon } from 'lucide-react';
import { BrandMark } from '@/components/shared/BrandMark';
import { resolveConsolePage, type AdminConsoleScope } from './consoleNavigation';

/** Desenho próprio (colunas sobre a linha de base), no mesmo tamanho e traço dos demais itens do menu. */
function IconeRelatorio({ size = 17, ...props }: SVGProps<SVGSVGElement> & { size?: number | string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" {...props}><path d="M4 20h16M7 16v-4M12 16V6M17 16V10" /></svg>;
}
/** Desenho próprio (cabeça e ombros), no mesmo traço dos demais itens. */
function IconeConta({ size = 17, ...props }: SVGProps<SVGSVGElement> & { size?: number | string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" {...props}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" /></svg>;
}
/** Desenho próprio (medalha na fita), no mesmo traço dos demais itens. */
function IconeConquista({ size = 17, ...props }: SVGProps<SVGSVGElement> & { size?: number | string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M8 3l2.5 6M16 3l-2.5 6" /><circle cx="12" cy="15" r="6" /><path d="M12 12.5v5" /></svg>;
}
/** Desenho próprio (livro aberto com marcador), no mesmo traço dos demais itens. */
function IconeBncc({ size = 17, ...props }: SVGProps<SVGSVGElement> & { size?: number | string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M3 5.5C5.5 4.5 9 4.5 12 6.5c3-2 6.5-2 9-1V19c-2.5-1-6-1-9 1-3-2-6.5-2-9-1z" /><path d="M12 6.5V20M16 5v5l1.5-1 1.5 1V5" /></svg>;
}
/** Desenho próprio (linha de pulso), no mesmo traço dos demais itens. */
function IconeSaude({ size = 17, ...props }: SVGProps<SVGSVGElement> & { size?: number | string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...props}><path d="M3 12h4l3-7 4 14 3-7h4" /></svg>;
}
/** Desenho próprio (prancheta com linhas), no mesmo traço dos demais itens. */
function IconePlano({ size = 17, ...props }: SVGProps<SVGSVGElement> & { size?: number | string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...props}><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3" /></svg>;
}
interface Item { label: string; to: string; icon: LucideIcon | typeof IconeRelatorio; active: boolean; }
export function AdminConsoleSidebar({ scope, collapsed = false, onToggle }: { scope: AdminConsoleScope; collapsed?: boolean; onToggle?: () => void }) {
  const location = useLocation();
  const page = resolveConsolePage(location.pathname).id;
  const navId = useId();
  const tooltipId = useId();
  const [tooltip, setTooltip] = useState<{ label: string; to: string; top: number; left: number } | null>(null);
  const platform = scope.kind === 'platform';
  // Suporte (só leitura) não vê o conteúdo da plataforma (módulos, jogos, colecionáveis), que é só de edição.
  const conteudo = platform && !scope.somenteLeitura;
  const coordenacao = scope.kind === 'company' && scope.coordenacao === true;
  const turmas = ['classes', 'new-class', 'class-detail'].includes(page);
  const planos = { label: 'Planos', to: '/admin/planos/modulo', icon: IconePlano, active: page === 'plans' || page === 'plan-detail' };
  // Professor só gerencia as próprias turmas; o restante do console é da gestão.
  const companies = ['companies', 'new-company', 'edit-company', 'data', 'summary', 'appearance', 'features'].includes(page);
  // Ordem pensada pela frequência de uso: painel, pessoas, ensino; cadastro e auditoria ficam no fim.
  // Professor só gerencia as próprias turmas; o restante do console é da gestão.
  const conta = { label: 'MINHA CONTA', items: [{ label: 'Minha conta', to: '/admin/conta', icon: IconeConta, active: page === 'account' }] };
  const groups: { label?: string; items: Item[] }[] = scope.kind === 'teacher' ? [
    { label: 'ENSINO', items: [{ label: 'Minhas turmas', to: '/admin/turmas', icon: BookOpen, active: turmas }, planos] },
    conta,
  ] : coordenacao ? [
    // Coordenação: turmas e relatório da escola; pessoas e configurações ficam com a direção.
    { label: 'ENSINO', items: [{ label: 'Turmas', to: '/admin/turmas', icon: BookOpen, active: turmas }, planos] },
    { label: 'RELATÓRIOS', items: [{ label: 'Relatório da escola', to: '/admin/relatorios/escola', icon: IconeRelatorio, active: page === 'school-report' }] },
    conta,
  ] : [
    { items: [{ label: 'Visão geral', to: '/admin/inicio', icon: LayoutDashboard, active: page === 'overview' }] },
    { label: 'RELATÓRIOS', items: [{ label: 'Relatório da escola', to: '/admin/relatorios/escola', icon: IconeRelatorio, active: page === 'school-report' }] },
    { label: 'PESSOAS', items: [
      { label: 'Usuários', to: '/admin/pessoas/usuarios', icon: Users, active: page === 'users' || page === 'edit-user' },
      { label: 'Convites', to: '/admin/pessoas/convites', icon: MailPlus, active: page === 'invitations' || page === 'new-invitation' },
      { label: 'Apelidos pendentes', to: '/admin/pessoas/apelidos', icon: UserRoundPen, active: page === 'nicknames' },
    ] },
    // ENSINO reúne o que o aluno usa: turmas e, na plataforma, o conteúdo (Aulas entra entre Turmas e Colecionáveis).
    { label: 'ENSINO', items: [
      { label: 'Turmas', to: '/admin/turmas', icon: BookOpen, active: turmas },
      ...(platform ? [] : [planos]),
      ...(conteudo ? [
        { label: 'Módulos', to: '/admin/modulos', icon: Library, active: ['lessons', 'modules', 'new-module', 'module-detail', 'lesson-editor'].includes(page) },
        { label: 'Jogos', to: '/admin/jogos/perguntas', icon: Gamepad2, active: page === 'game-content' },
        { label: 'Colecionáveis', to: '/admin/colecionaveis/itens', icon: Gem, active: page === 'collectibles' },
        { label: 'Conquistas', to: '/admin/conquistas', icon: IconeConquista, active: page === 'achievements' },
      ] : []),
    ] },
    // CONTEÚDO: catálogo pedagógico que as aulas e os planos de aula usam (só a plataforma edita).
    ...(conteudo ? [{ label: 'CONTEÚDO', items: [{ label: 'BNCC', to: '/admin/conteudo/bncc', icon: IconeBncc, active: page === 'bncc' }] }] : []),
    ...(platform ? [
      { label: 'EMPRESAS', items: [
        { label: 'Cadastro de empresas', to: '/admin/empresas', icon: Building2, active: companies },
        { label: 'Pilotos escolares', to: '/admin/operacao/pilotos', icon: School, active: ['pilots', 'new-pilot', 'edit-pilot'].includes(page) },
      ] },
      { label: 'AUDITORIA', items: [
        { label: 'Eventos administrativos', to: '/admin/auditoria/eventos', icon: ScrollText, active: page === 'audit-events' },
        { label: 'Configurações alteradas', to: '/admin/auditoria/configuracoes', icon: History, active: page === 'audit-settings' },
      ] },
      { label: 'PLATAFORMA', items: [{ label: 'Saúde do sistema', to: '/admin/plataforma/saude', icon: IconeSaude, active: page === 'system-health' }] },
    ] : [
      { label: 'MINHA EMPRESA', items: [
        { label: 'Dados da empresa', to: '/admin/configuracoes/dados', icon: FileText, active: page === 'data' },
        { label: 'Aparência', to: '/admin/configuracoes/aparencia', icon: Palette, active: page === 'appearance' },
      ] },
      conta,
    ]),
  ];
  const showTooltip = (element: HTMLElement, item: Item) => {
    if (!collapsed) return;
    const rect = element.getBoundingClientRect();
    setTooltip({ label: item.label, to: item.to, left: rect.right + 10, top: Math.min(window.innerHeight - 40, Math.max(8, rect.top + (rect.height - 32) / 2)) });
  };
  return <aside className={`admin-console-sidebar${collapsed ? ' is-collapsed' : ''}`} aria-label="Navegação administrativa">
    <div className="admin-console-sidebar-header">
      <Link className="admin-console-brand" to={scope.kind === 'teacher' || coordenacao ? '/admin/turmas' : '/admin/inicio'} aria-label="SecurePlay, visão geral"><span className="admin-console-brand-mark"><BrandMark decorative /></span><span className="admin-console-brand-copy"><strong>SecurePlay</strong><small>Administração</small></span></Link>
      {onToggle && <button type="button" className="admin-console-icon-button admin-console-collapse-menu" aria-controls={navId} aria-expanded={!collapsed} aria-label={collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'} title={collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'} onClick={() => { setTooltip(null); onToggle(); }}>{collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}</button>}
    </div>
    <nav id={navId} className="admin-console-nav" aria-label="Menu principal" onScroll={() => setTooltip(null)}>
      {groups.map((group, index) => <div className={`admin-console-nav-group${group.label ? '' : ' is-unlabeled'}`} role="group" aria-label={group.label ?? 'Início'} key={group.label ?? index}>
        {group.label && <span className="admin-console-nav-label" aria-hidden="true">{group.label}</span>}
        {group.items.map((item) => <Link key={item.to} className={`admin-console-nav-link${item.active ? ' is-active' : ''}`} to={item.to} aria-label={item.label} aria-current={item.active ? 'page' : undefined} aria-describedby={collapsed && tooltip?.to === item.to ? tooltipId : undefined} onMouseEnter={(event) => showTooltip(event.currentTarget, item)} onMouseLeave={() => setTooltip(null)} onFocus={(event) => showTooltip(event.currentTarget, item)} onBlur={() => setTooltip(null)} onClick={() => setTooltip(null)}><item.icon size={17} aria-hidden="true" /><span className="admin-console-nav-text">{item.label}</span></Link>)}
      </div>)}
    </nav>
    <div className="admin-console-sidebar-foot">Console administrativo</div>
    {collapsed && tooltip && createPortal(<div id={tooltipId} role="tooltip" className="admin-console-nav-tooltip" style={{ left: tooltip.left, top: tooltip.top }}>{tooltip.label}</div>, document.querySelector('.admin-console') ?? document.body)}
  </aside>;
}
