/** Rotas do construtor no console: módulos (`/admin/modulos`) e o editor de aula (`/admin/aulas/:id`). */

export type PassoEditor = 'dados' | 'conteudo' | 'quiz' | 'publicar';
export type AbaModulo = 'aulas' | 'dados' | 'plano';

export const PASSOS: readonly { id: PassoEditor; rotulo: string }[] = [
  { id: 'dados', rotulo: 'Dados' },
  { id: 'conteudo', rotulo: 'Conteúdo' },
  { id: 'quiz', rotulo: 'Quiz' },
  { id: 'publicar', rotulo: 'Revisar e publicar' },
];

export const MODULOS_PATH = '/admin/modulos';
export const aulaPath = (aulaId: number, passo: PassoEditor = 'conteudo') => `/admin/aulas/${aulaId}/${passo}`;
export const moduloPath = (moduloId: number, aba: AbaModulo = 'aulas') => `${MODULOS_PATH}/${moduloId}/${aba}`;

/** `/admin/aulas/12/quiz` → { aulaId: 12, passo: 'quiz' }; outras rotas devolvem null. */
export function rotaDoEditor(pathname: string): { aulaId: number; passo: PassoEditor } | null {
  const m = /^\/admin\/aulas\/([1-9]\d{0,9})(?:\/(dados|conteudo|quiz|publicar))?\/?$/.exec(pathname);
  if (!m) return null;
  return { aulaId: Number(m[1]), passo: (m[2] as PassoEditor | undefined) ?? 'conteudo' };
}

export type RotaModulos =
  | { tipo: 'lista' }
  | { tipo: 'novo' }
  | { tipo: 'modulo'; moduloId: number; aba: AbaModulo };

/** `/admin/modulos`, `/admin/modulos/novo` e `/admin/modulos/7/dados` (ou `/plano`); outras rotas devolvem null. */
export function rotaDosModulos(pathname: string): RotaModulos | null {
  if (/^\/admin\/modulos\/?$/.test(pathname)) return { tipo: 'lista' };
  if (/^\/admin\/modulos\/novo\/?$/.test(pathname)) return { tipo: 'novo' };
  const m = /^\/admin\/modulos\/([1-9]\d{0,9})(?:\/(aulas|dados|plano))?\/?$/.exec(pathname);
  if (!m) return null;
  return { tipo: 'modulo', moduloId: Number(m[1]), aba: (m[2] as AbaModulo | undefined) ?? 'aulas' };
}
