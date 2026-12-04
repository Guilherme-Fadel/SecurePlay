/** Rotas do construtor de aulas no console (`/admin/aulas`). */

export type PassoEditor = 'dados' | 'conteudo' | 'quiz' | 'publicar';

export const PASSOS: readonly { id: PassoEditor; rotulo: string }[] = [
  { id: 'dados', rotulo: 'Dados' },
  { id: 'conteudo', rotulo: 'Conteúdo' },
  { id: 'quiz', rotulo: 'Quiz' },
  { id: 'publicar', rotulo: 'Revisar e publicar' },
];

export const aulaPath = (aulaId: number, passo: PassoEditor = 'conteudo') => `/admin/aulas/${aulaId}/${passo}`;

/** `/admin/aulas/12/quiz` → { aulaId: 12, passo: 'quiz' }; a lista devolve null. */
export function rotaDoEditor(pathname: string): { aulaId: number; passo: PassoEditor } | null {
  const m = /^\/admin\/aulas\/([1-9]\d{0,9})(?:\/(dados|conteudo|quiz|publicar))?\/?$/.exec(pathname);
  if (!m) return null;
  return { aulaId: Number(m[1]), passo: (m[2] as PassoEditor | undefined) ?? 'conteudo' };
}
