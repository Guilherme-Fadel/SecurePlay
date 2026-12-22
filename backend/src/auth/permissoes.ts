import { SetMetadata } from '@nestjs/common';
import { Role } from './roles.enum';

const { ADMIN, COORDINATOR, TEACHER, PLATFORM_ADMIN, SUPPORT } = Role;

/**
 * A7: o que cada papel pode fazer, num lugar só. Aqui fica só "este papel faz
 * este tipo de ação"; o escopo (qual escola, quais turmas) continua nos services
 * (`TurmaAcessoService`, empresa vinda do banco).
 *
 * - Coordenação (`coordinator`): vê todas as turmas da escola e edita o pedagógico,
 *   mas não gere pessoas, papéis, configurações, importação nem LGPD.
 * - Suporte (`support`): lê o console da plataforma; nenhuma escrita (o
 *   `RolesGuard` recusa qualquer método de escrita fora da própria conta).
 */
export const CAPACIDADES = {
  /** Abrir a turma (/turmas/:id): jornada, painel, tarefas, desafios, ao vivo, alunos, certificados. */
  'turma.ver': [ADMIN, COORDINATOR, TEACHER, PLATFORM_ADMIN, SUPPORT],
  /** Jornada, abertura de aulas, tarefas, desafios, salas ao vivo, trava de nível. */
  'turma.editar_pedagogico': [ADMIN, COORDINATOR, TEACHER, PLATFORM_ADMIN],
  /** Planilha de alunos, convites em lote, redefinição de acesso e responsáveis. */
  'turma.gerir_alunos': [ADMIN, TEACHER, PLATFORM_ADMIN],
  /** Relatório da turma em planilha (pode levar dados pessoais). */
  'turma.exportar': [ADMIN, COORDINATOR, TEACHER, PLATFORM_ADMIN],
  /**
   * Biblioteca de planos (P6): escrever planos de módulo e de aula e vincular nas
   * próprias turmas. Direção e coordenação também leem os da escola inteira.
   */
  'escola.planos': [ADMIN, COORDINATOR, TEACHER],
  /** Lista de turmas da escola, professores e alunos vinculados (só leitura). */
  'escola.ver_turmas': [ADMIN, COORDINATOR],
  /** Aviso à turma pela gestão da escola. */
  'escola.avisar_turma': [ADMIN, COORDINATOR],
  /** Relatório da escola (R5) e painel da escola. */
  'escola.relatorios': [ADMIN, COORDINATOR],
  /** Usuários, convites, papéis, configurações, cadastro, LGPD e estrutura das turmas. */
  'escola.gerir': [ADMIN],
  /** Console da plataforma em leitura: empresas, usuários, turmas, relatórios, auditoria. */
  'plataforma.ler': [PLATFORM_ADMIN, SUPPORT],
  /** Qualquer escrita na plataforma e exportações de dados pessoais em massa. */
  'plataforma.escrever': [PLATFORM_ADMIN],
} as const satisfies Record<string, readonly Role[]>;

export type Capacidade = keyof typeof CAPACIDADES;

export function pode(
  ator: { role: Role | string } | null | undefined,
  capacidade: Capacidade,
): boolean {
  return (
    !!ator && (CAPACIDADES[capacidade] as readonly string[]).includes(ator.role)
  );
}

/** Papéis para `@Roles(...papeisCom('turma.ver'))`. */
export function papeisCom(capacidade: Capacidade): Role[] {
  return [...CAPACIDADES[capacidade]];
}

/** Contas de adulto da gestão: MFA, sem apelido nem ranking, só com e-mail. */
export const PAPEIS_DE_GESTAO: readonly Role[] = [
  ADMIN,
  COORDINATOR,
  TEACHER,
  PLATFORM_ADMIN,
  SUPPORT,
];

export function ehGestao(role: Role | string | null | undefined): boolean {
  return (PAPEIS_DE_GESTAO as readonly string[]).includes(role ?? '');
}

/** Contas da plataforma: sem escola; só a plataforma edita, inativa ou anonimiza. */
export function ehDaPlataforma(
  role: Role | string | null | undefined,
): boolean {
  return role === PLATFORM_ADMIN || role === SUPPORT;
}

/** Direção e coordenação enxergam todas as turmas da própria escola. */
export function veTodaAEscola(role: Role | string | null | undefined): boolean {
  return role === ADMIN || role === COORDINATOR;
}

const METODOS_DE_LEITURA = new Set(['GET', 'HEAD', 'OPTIONS']);

export function metodoDeLeitura(metodo: string | undefined): boolean {
  return METODOS_DE_LEITURA.has((metodo ?? '').toUpperCase());
}

export const ESCRITA_DA_PROPRIA_CONTA = 'escritaDaPropriaConta';

/**
 * Escrita que só mexe na própria conta (sair, trocar senha, MFA, acessibilidade,
 * marcar notificação). É a única escrita que o suporte (só leitura) faz.
 */
export const EscritaDaPropriaConta = () =>
  SetMetadata(ESCRITA_DA_PROPRIA_CONTA, true);

export const SEM_DADOS_DE_ALUNOS = 'semDadosDeAlunos';

/**
 * Leitura do console sem dado pessoal de aluno (resumos, empresas, tema,
 * parâmetros, auditoria). As demais leituras do suporte vão para a auditoria.
 */
export const SemDadosDeAlunos = () => SetMetadata(SEM_DADOS_DE_ALUNOS, true);
