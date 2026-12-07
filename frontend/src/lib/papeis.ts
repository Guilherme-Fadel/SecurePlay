/**
 * Papéis das contas (A7). O backend decide o que cada papel pode; aqui ficam só
 * os rótulos e o que a tela mostra ou esconde.
 */
export type Papel = 'user' | 'teacher' | 'coordinator' | 'admin' | 'platform_admin' | 'support';

const ROTULOS: Record<Papel, string> = {
  user: 'Aluno',
  teacher: 'Professor',
  coordinator: 'Coordenação',
  admin: 'Administrador',
  platform_admin: 'Gestão da plataforma',
  support: 'Suporte',
};

/** Rótulo do papel nas listas, convites e filtros; aluno e papel desconhecido não levam rótulo. */
export function rotuloDoPapel(role?: string | null): string | null {
  if (!role || role === 'user') return null;
  return ROTULOS[role as Papel] ?? null;
}

const GESTAO = new Set<string>(['admin', 'coordinator', 'teacher', 'platform_admin', 'support']);

/** Contas de adulto da gestão: sem apelido, ranking nem missão diária. */
export function ehPapelDeGestao(role?: string | null): boolean {
  return GESTAO.has(role ?? '');
}

/** Suporte da plataforma: console inteiro em leitura. */
export function ehSomenteLeitura(user: { role?: string } | null | undefined): boolean {
  return user?.role === 'support';
}
