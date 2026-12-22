import type { CurrentUser } from '@/services/me';
import type { CollectibleKind } from '@/services/adminCollectibles';
import { STUDENT_HOME_PATH } from '@/lib/appPaths';

export type AdminConsoleRouteId = 'overview' | 'companies' | 'people' | 'settings' | 'operations' | 'classes';
export type AdminConsoleScope =
  /** Direção da escola; `coordenacao`: coordenação pedagógica (turmas e relatórios, sem pessoas nem configurações). */
  | { kind: 'company'; empresaId: number; coordenacao?: boolean }
  /** Plataforma; `somenteLeitura`: suporte, que só consulta. */
  | { kind: 'platform'; empresaId: number | null; somenteLeitura?: boolean }
  | { kind: 'teacher'; empresaId: number };

export const adminConsoleRoutes: Record<AdminConsoleRouteId, { path: string; label: string; stage: string }> = {
  overview: { path: '/admin/inicio', label: 'Visão geral', stage: 'E2' },
  companies: { path: '/admin/empresas', label: 'Cadastro de empresas', stage: 'E4' },
  people: { path: '/admin/pessoas', label: 'Pessoas', stage: 'E5' },
  settings: { path: '/admin/configuracoes', label: 'Configurações', stage: 'E6' },
  operations: { path: '/admin/operacao', label: 'Operação', stage: 'E7' },
  classes: { path: '/admin/turmas', label: 'Turmas', stage: 'T1' },
};

export function initialAuthenticatedPath(user: Pick<CurrentUser, 'role'> | null | undefined): string {
  if (user?.role === 'teacher' || user?.role === 'coordinator') return '/admin/turmas';
  return user?.role === 'admin' || user?.role === 'platform_admin' || user?.role === 'support' ? '/admin/inicio' : STUDENT_HOME_PATH;
}

export function hasAdminConsoleAccess(user: CurrentUser | null | undefined): boolean {
  return ['admin', 'coordinator', 'teacher', 'platform_admin', 'support'].includes(user?.role ?? '');
}

export function resolveAdminConsoleScope(user: CurrentUser): AdminConsoleScope | null {
  if (user.role === 'platform_admin') return { kind: 'platform', empresaId: null };
  if (user.role === 'support') return { kind: 'platform', empresaId: null, somenteLeitura: true };
  const empresaId = user.empresa_id;
  const escolaValida = typeof empresaId === 'number' && Number.isInteger(empresaId) && empresaId > 0;
  if (user.role === 'admin' && escolaValida) return { kind: 'company', empresaId };
  if (user.role === 'coordinator' && escolaValida) return { kind: 'company', empresaId, coordenacao: true };
  // Professor usa o console só para as próprias turmas; o backend decide o escopo.
  if (user.role === 'teacher' && escolaValida) return { kind: 'teacher', empresaId };
  return null;
}

export function adminConsolePath(routeId: AdminConsoleRouteId): string {
  return adminConsoleRoutes[routeId].path;
}

export type ConsolePageId = 'overview' | 'companies' | 'new-company' | 'edit-company' | 'summary' | 'users' | 'edit-user' | 'nicknames' | 'invitations' | 'new-invitation' | 'data' | 'appearance' | 'features' | 'audit-settings' | 'audit-events' | 'pilots' | 'new-pilot' | 'edit-pilot' | 'classes' | 'new-class' | 'class-detail' | 'collectibles' | 'achievements' | 'game-content' | 'lessons' | 'modules' | 'new-module' | 'module-detail' | 'lesson-editor' | 'school-report' | 'account' | 'unavailable' | 'system-health' | 'bncc' | 'plans' | 'plan-detail';
const consolePages: Array<{ pattern: RegExp; id: ConsolePageId; title: string; list?: boolean }> = [
  { pattern: /^\/admin\/(?:inicio|visao-geral)\/?$/, id: 'overview', title: 'Visão geral' },
  { pattern: /^\/admin\/empresas\/?$/, id: 'companies', title: 'Cadastro de empresas', list: true },
  { pattern: /^\/admin\/empresas\/nova\/?$/, id: 'new-company', title: 'Nova empresa' },
  { pattern: /^\/admin\/empresas\/[1-9]\d*\/editar\/?$/, id: 'edit-company', title: 'Editar empresa' },
  { pattern: /^\/admin\/empresas\/\d+(?:\/resumo)?\/?$/, id: 'summary', title: 'Resumo da empresa' },
  { pattern: /^\/admin\/pessoas(?:\/usuarios)?\/?$/, id: 'users', title: 'Usuários', list: true },
  { pattern: /^\/admin\/pessoas\/usuarios\/[1-9]\d*\/editar\/?$/, id: 'edit-user', title: 'Gerenciar usuário' },
  { pattern: /^\/admin\/pessoas\/apelidos\/?$/, id: 'nicknames', title: 'Apelidos pendentes', list: true },
  { pattern: /^\/admin\/pessoas\/convites\/?$/, id: 'invitations', title: 'Convites', list: true },
  { pattern: /^\/admin\/pessoas\/convites\/novo\/?$/, id: 'new-invitation', title: 'Novo convite' },
  { pattern: /^\/admin\/configuracoes(?:\/dados)?\/?$/, id: 'data', title: 'Dados da empresa' },
  { pattern: /^\/admin\/configuracoes\/aparencia\/?$/, id: 'appearance', title: 'Aparência' },
  { pattern: /^\/admin\/configuracoes\/funcionalidades\/?$/, id: 'features', title: 'Funcionalidades' },
  { pattern: /^\/admin\/auditoria\/configuracoes\/?$/, id: 'audit-settings', title: 'Configurações alteradas', list: true },
  { pattern: /^\/admin\/auditoria\/eventos\/?$/, id: 'audit-events', title: 'Eventos administrativos', list: true },
  { pattern: /^\/admin\/operacao\/pilotos\/?$/, id: 'pilots', title: 'Pilotos escolares', list: true },
  { pattern: /^\/admin\/operacao\/pilotos\/novo\/?$/, id: 'new-pilot', title: 'Novo piloto' },
  { pattern: /^\/admin\/operacao\/pilotos\/\d+\/editar\/?$/, id: 'edit-pilot', title: 'Editar piloto' },
  { pattern: /^\/admin\/colecionaveis(?:\/(?:itens|kits))?\/?$/, id: 'collectibles', title: 'Colecionáveis' },
  { pattern: /^\/admin\/conquistas\/?$/, id: 'achievements', title: 'Conquistas' },
  { pattern: /^\/admin\/jogos(?:\/(?:perguntas|phishing|dados))?\/?$/, id: 'game-content', title: 'Jogos', list: true },
  { pattern: /^\/admin\/aulas\/?$/, id: 'lessons', title: 'Módulos' },
  { pattern: /^\/admin\/modulos\/?$/, id: 'modules', title: 'Módulos', list: true },
  { pattern: /^\/admin\/modulos\/novo\/?$/, id: 'new-module', title: 'Novo módulo' },
  { pattern: /^\/admin\/modulos\/[1-9]\d*(?:\/(?:aulas|dados))?\/?$/, id: 'module-detail', title: 'Módulo' },
  { pattern: /^\/admin\/aulas\/[1-9]\d*(?:\/(?:dados|conteudo|quiz|publicar))?\/?$/, id: 'lesson-editor', title: 'Editar aula' },
  { pattern: /^\/admin\/conteudo\/bncc\/?$/, id: 'bncc', title: 'BNCC', list: true },
  { pattern: /^\/admin\/planos(?:\/(?:modulo|aula))?\/?$/, id: 'plans', title: 'Planos', list: true },
  { pattern: /^\/admin\/planos\/(?:novo|[1-9]\d*)\/?$/, id: 'plan-detail', title: 'Plano' },
  { pattern: /^\/admin\/relatorios\/escola\/?$/, id: 'school-report', title: 'Relatório da escola' },
  { pattern: /^\/admin\/plataforma\/saude\/?$/, id: 'system-health', title: 'Saúde do sistema' },
  { pattern: /^\/admin\/conta\/?$/, id: 'account', title: 'Minha conta' },
  { pattern: /^\/admin\/turmas\/?$/, id: 'classes', title: 'Turmas', list: true },
  { pattern: /^\/admin\/turmas\/nova\/?$/, id: 'new-class', title: 'Nova turma' },
  // Abas de turma que são lista: a grade ocupa a altura da tela e pagina, como as demais listas.
  { pattern: /^\/admin\/turmas\/[1-9]\d*\/(?:tarefas|alunos|professores)\/?$/, id: 'class-detail', title: 'Turma', list: true },
  { pattern: /^\/admin\/turmas\/[1-9]\d*(?:\/(?:jornada|painel|tarefas|desafio|ao-vivo|alunos|professores|dados))?\/?$/, id: 'class-detail', title: 'Turma' },
];

export type TurmaTab = 'jornada' | 'painel' | 'tarefas' | 'desafio' | 'ao-vivo' | 'alunos' | 'professores' | 'dados';

/** Aba da turma pela rota (`/admin/turmas/7/alunos` ou no escopo de uma empresa); padrão: Jornada. */
export function turmaTabFromPath(pathname: string): TurmaTab {
  const match = pathname.match(/\/turmas\/[1-9]\d*\/(jornada|painel|tarefas|desafio|ao-vivo|alunos|professores|dados)\/?$/);
  return (match?.[1] as TurmaTab | undefined) ?? 'jornada';
}

export function turmaIdFromPath(pathname: string): number | null {
  const match = pathname.match(/\/turmas\/([1-9]\d*)(?:\/|$)/);
  return match ? Number(match[1]) : null;
}

/** Aba de Colecionáveis pela rota (`/admin/colecionaveis/kits`); padrão: itens avulsos. */
export function collectiblesKindFromPath(pathname: string): CollectibleKind {
  return /^\/admin\/colecionaveis\/kits\/?$/.test(pathname) ? 'kits' : 'items';
}

export function collectiblesPath(kind: CollectibleKind): string {
  return kind === 'kits' ? '/admin/colecionaveis/kits' : '/admin/colecionaveis/itens';
}

export function resolveConsolePage(pathname: string) {
  const direct = consolePages.find((page) => page.pattern.test(pathname));
  const scopedPath = pathname.replace(/^\/admin\/empresas\/\d+(?=\/)/, '/admin');
  const page = direct ?? consolePages.find((item) => item.pattern.test(scopedPath));
  return page ?? { id: 'unavailable' as const, title: 'Página indisponível', list: false };
}
