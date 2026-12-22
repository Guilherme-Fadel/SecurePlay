import type { TipoPlano } from '@/services/planosAula';

export const PLANOS_PATH = '/admin/planos';

export const planosPath = (tipo: TipoPlano) => `${PLANOS_PATH}/${tipo}`;
export const planoPath = (id: number) => `${PLANOS_PATH}/${id}`;

/** Aba da lista pela rota (`/admin/planos/aula`); padrão: planos de módulo. */
export const tipoDosPlanos = (pathname: string): TipoPlano => (/^\/admin\/planos\/aula\/?$/.test(pathname) ? 'aula' : 'modulo');

/** Id do plano em `/admin/planos/12`; `null` em `/admin/planos/novo` e nas listas. */
export function planoIdDaRota(pathname: string): number | null {
  const m = pathname.match(/^\/admin\/planos\/([1-9]\d*)\/?$/);
  return m ? Number(m[1]) : null;
}

/** Atalho da turma: `/admin/planos/novo?tipo=aula&modulo=7&aula=35&turma=1`. */
export function novoPlanoPath(dados: { tipo: TipoPlano; modulo?: number; aula?: number; turma?: number }) {
  const q = new URLSearchParams({ tipo: dados.tipo });
  if (dados.modulo) q.set('modulo', String(dados.modulo));
  if (dados.aula) q.set('aula', String(dados.aula));
  if (dados.turma) q.set('turma', String(dados.turma));
  return `${PLANOS_PATH}/novo?${q.toString()}`;
}
