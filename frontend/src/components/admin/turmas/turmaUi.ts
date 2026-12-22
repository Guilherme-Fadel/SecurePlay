import { isAxiosError } from 'axios';

/** Anos oferecidos no cadastro e no filtro: o atual, o anterior e o próximo. */
export function anosLetivos(hoje = new Date()): number[] {
  const atual = hoje.getFullYear();
  return [atual + 1, atual, atual - 1];
}

/** Mensagem do backend (texto ou lista do ValidationPipe) ou a mensagem padrão da tela. */
export function mensagemDeErro(error: unknown, padrao: string): string {
  if (!isAxiosError(error)) return padrao;
  const message: unknown = (error.response?.data as { message?: unknown } | undefined)?.message;
  if (typeof message === 'string' && message.trim()) return message;
  if (Array.isArray(message) && typeof message[0] === 'string') return message[0];
  return padrao;
}

export function statusDoErro(error: unknown): number | undefined {
  return isAxiosError(error) ? error.response?.status : undefined;
}

/** Rotas da turma no console: escola do admin/professor (`/admin`) ou empresa da plataforma. */
export interface EscopoTurmas {
  empresaId?: number;
  base: string;
  gestao: boolean;
  /** Criar, editar e arquivar a turma, vincular professores, pôr e tirar alunos. Padrão: `gestao`. */
  estrutura?: boolean;
  /** Jornada, aulas, tarefas, desafios, ao vivo, nível dos jogos e avisos. Padrão: sim. */
  pedagogico?: boolean;
  /** Planilha, folha de acesso, redefinição de acesso e responsáveis. Padrão: sim. */
  alunos?: boolean;
  /** Relatório da turma em planilha. Padrão: sim. */
  exportar?: boolean;
}

/** A7: o que cada papel faz na turma além de ver; o backend confere de novo. */
export function permissoesDeTurma(role?: string): Pick<EscopoTurmas, 'estrutura' | 'pedagogico' | 'alunos' | 'exportar'> {
  if (role === 'support') return { estrutura: false, pedagogico: false, alunos: false, exportar: false };
  if (role === 'coordinator') return { estrutura: false, alunos: false };
  return {};
}

export const podeEstrutura = (escopo: EscopoTurmas) => escopo.gestao && escopo.estrutura !== false;
export const podePedagogico = (escopo: EscopoTurmas) => escopo.pedagogico !== false;
export const podeGerirAlunos = (escopo: EscopoTurmas) => escopo.alunos !== false;
export const podeExportar = (escopo: EscopoTurmas) => escopo.exportar !== false;

export function rotaTurma(escopo: EscopoTurmas, turmaId?: number, aba?: string): string {
  if (turmaId === undefined) return `${escopo.base}/turmas`;
  return `${escopo.base}/turmas/${turmaId}${aba ? `/${aba}` : ''}`;
}

/** Imprime só um trecho da tela (regras em turma-painel.css, relatorio-escola.css e planos.css); "Salvar como PDF" do navegador gera o arquivo. */
export function imprimirTrecho(classe: 'imprimindo-painel' | 'imprimindo-folha' | 'imprimindo-relatorio' | 'imprimindo-plano') {
  const limpar = () => { document.body.classList.remove(classe); window.removeEventListener('afterprint', limpar); };
  document.body.classList.add(classe);
  window.addEventListener('afterprint', limpar);
  window.print();
}
