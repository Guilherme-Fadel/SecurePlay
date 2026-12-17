import { isoToBrasiliaLocal } from '@/lib/brasiliaTime';

/**
 * Exportação da turma para o sistema da escola (R9). Espelha as regras do
 * backend (`exportacao-escolar.regras.ts`); o servidor continua sendo a autoridade.
 */
export type FormatoEscolar = 'classroom' | 'moodle' | 'frequencia';
export type TipoPeriodo = 'mes_atual' | '30d' | '90d' | 'personalizado';
export type SeparadorMoodle = 'virgula' | 'ponto-e-virgula';
export type AgrupamentoFrequencia = 'semana' | 'mes';

export const FORMATOS_ESCOLARES: Array<{ valor: FormatoEscolar; rotulo: string; descricao: string }> = [
  {
    valor: 'classroom',
    rotulo: 'Notas (Google Classroom)',
    descricao: 'Mesmo layout da planilha de notas do Classroom: sobrenome, nome, identificação do aluno e uma coluna por aula da jornada (quiz) e por tarefa com prazo no período. CSV com vírgula, para abrir no Planilhas Google.',
  },
  {
    valor: 'moodle',
    rotulo: 'Moodle (livro de notas)',
    descricao: 'Arquivo para "Importar notas" em CSV no Moodle: identificação, nome completo e uma coluna por aula da jornada (quiz) e por tarefa com prazo no período. Escolha o separador configurado na importação.',
  },
  {
    valor: 'frequencia',
    rotulo: 'Frequência de atividade',
    descricao: 'Dias com atividade de cada aluno no período, por semana ou por mês, com aulas concluídas, partidas e XP. Em planilha (abre direto no Excel) ou em PDF para imprimir.',
  },
];

export const PERIODOS_EXPORTACAO: Array<{ valor: TipoPeriodo; rotulo: string }> = [
  { valor: 'mes_atual', rotulo: 'Mês atual' },
  { valor: '30d', rotulo: 'Últimos 30 dias' },
  { valor: '90d', rotulo: 'Últimos 90 dias' },
  { valor: 'personalizado', rotulo: 'Personalizado (até 12 meses)' },
];

/** "Até 12 meses": 366 dias contando o primeiro e o último, como no backend. */
export const MAXIMO_DIAS_PERIODO = 366;

export interface FormExportacao {
  formato: FormatoEscolar;
  periodo: TipoPeriodo;
  de: string;
  ate: string;
  separador: SeparadorMoodle;
  agrupar: AgrupamentoFrequencia;
}

const DIA_MS = 24 * 60 * 60 * 1000;
const CHAVE = /^\d{4}-\d{2}-\d{2}$/;
const diaUtc = (chave: string) => Date.parse(`${chave}T00:00:00Z`);
const chaveValida = (chave: string) => CHAVE.test(chave) && !Number.isNaN(diaUtc(chave)) && new Date(diaUtc(chave)).toISOString().slice(0, 10) === chave;

/** Hoje (`YYYY-MM-DD`) no calendário de Brasília. */
export function hojeEmBrasilia(agora = new Date()): string {
  return isoToBrasiliaLocal(agora.toISOString()).slice(0, 10);
}

export function formInicial(agora = new Date()): FormExportacao {
  const hoje = hojeEmBrasilia(agora);
  return { formato: 'classroom', periodo: 'mes_atual', de: `${hoje.slice(0, 7)}-01`, ate: hoje, separador: 'virgula', agrupar: 'semana' };
}

export interface ValidacaoExportacao {
  erro?: string;
  params: Record<string, string> | null;
}

/** Parâmetros da rota `GET /turmas/:id/exportar/:formato`, ou o erro do período personalizado. */
export function validarExportacao(form: FormExportacao, agora = new Date()): ValidacaoExportacao {
  const params: Record<string, string> = { periodo: form.periodo };
  if (form.periodo === 'personalizado') {
    if (!chaveValida(form.de) || !chaveValida(form.ate)) return { erro: 'Informe a data inicial e a final.', params: null };
    if (form.ate > hojeEmBrasilia(agora)) return { erro: 'A data final não pode ficar no futuro.', params: null };
    if (form.de > form.ate) return { erro: 'A data inicial precisa ser antes da final.', params: null };
    if ((diaUtc(form.ate) - diaUtc(form.de)) / DIA_MS + 1 > MAXIMO_DIAS_PERIODO) return { erro: 'O período pode ter no máximo 12 meses.', params: null };
    params.de = form.de;
    params.ate = form.ate;
  }
  if (form.formato === 'moodle') params.separador = form.separador;
  if (form.formato === 'frequencia') params.agrupar = form.agrupar;
  return { params };
}
