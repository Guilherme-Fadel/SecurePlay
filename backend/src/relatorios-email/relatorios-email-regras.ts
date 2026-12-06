import { createHmac } from 'crypto';
import { Role } from '../auth/roles.enum';
import { getLocalDateKey } from '../common/utils/date.utils';
import {
  meiaNoiteSP,
  segundaDaSemana,
  somarDias,
} from '../turma/desafios/desafios-regras';
import { gerarToken, hashToken } from '../responsaveis/responsaveis-regras';
import type {
  RelatorioEmailPreferencia,
  TipoRelatorioEmail,
} from './relatorio-email-preferencia.entity';

/**
 * Regras puras dos relatórios agendados (R7): calendário (segunda 08:00 e dia 1
 * 08:00 em Brasília), tipo por papel e token de descadastro. Sem I/O; o relógio
 * vem sempre de quem chama.
 */

/** Hora (Brasília) a partir da qual o relatório do período anterior sai. */
export const HORA_RELATORIO = 8;
/** Aluno sem atividade há pelo menos isso entra no aviso ao professor. */
export const DIAS_SEM_ATIVIDADE = 14;
/** No máximo estes alunos são citados por turma (só o primeiro nome ou apelido). */
export const MAX_ALUNOS_CITADOS = 5;
/** Turmas detalhadas no e-mail; as demais ficam no console. */
export const MAX_TURMAS_NO_EMAIL = 10;

const HORA_MS = 60 * 60 * 1000;
const DIA_MS = 24 * HORA_MS;

/**
 * Semana a relatar: a segunda (`YYYY-MM-DD`) da semana anterior, a partir de
 * segunda 08:00 de Brasília; antes disso, `null`. Quem não coube no orçamento de
 * segunda recebe nos dias seguintes, até o próximo ciclo.
 */
export function semanaDoRelatorio(agora: Date): string | null {
  const segunda = segundaDaSemana(agora);
  const liberado = meiaNoiteSP(segunda).getTime() + HORA_RELATORIO * HORA_MS;
  return agora.getTime() >= liberado ? somarDias(segunda, -7) : null;
}

/** `2026-12` → `2026-11`. */
export function mesAnterior(mes: string): string {
  const [ano, numero] = mes.split('-').map(Number);
  const total = ano * 12 + (numero - 1) - 1;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** `2026-12` → `2027-01`. */
export function proximoMes(mes: string): string {
  const [ano, numero] = mes.split('-').map(Number);
  const total = ano * 12 + (numero - 1) + 1;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/**
 * Mês a relatar (`YYYY-MM`): o mês anterior, a partir do dia 1 às 08:00 de
 * Brasília; antes disso, `null`. O atraso pelo orçamento sai nos dias seguintes.
 */
export function mesDoRelatorio(agora: Date): string | null {
  const atual = getLocalDateKey(agora).slice(0, 7);
  const liberado =
    meiaNoiteSP(`${atual}-01`).getTime() + HORA_RELATORIO * HORA_MS;
  return agora.getTime() >= liberado ? mesAnterior(atual) : null;
}

/** Início (dia 1 00:00) e fim exclusivo (dia 1 do mês seguinte) em Brasília. */
export function limitesDoMes(mes: string): { inicio: Date; fim: Date } {
  return {
    inicio: meiaNoiteSP(`${mes}-01`),
    fim: meiaNoiteSP(`${proximoMes(mes)}-01`),
  };
}

const MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

/** `2026-11` → `novembro de 2026`. */
export function mesPorExtenso(mes: string): string {
  const [ano, numero] = mes.split('-');
  return `${MESES[Number(numero) - 1] ?? numero} de ${ano}`;
}

/** Corte do aviso "sem atividade": agora menos 14 dias. */
export function corteSemAtividade(agora: Date): Date {
  return new Date(agora.getTime() - DIAS_SEM_ATIVIDADE * DIA_MS);
}

/** Professor recebe o semanal; direção da escola, o mensal; os demais, nada. */
export function tipoDoPapel(role: string | null | undefined) {
  if (role === Role.TEACHER) return 'semanal_professor' as const;
  if (role === Role.ADMIN) return 'mensal_escola' as const;
  return null;
}

function chaveDoServidor(): string {
  const base = process.env.JWT_SECRET?.trim();
  if (!base) throw new Error('JWT_SECRET não definido');
  return createHmac('sha256', base)
    .update('relatorio-email-descadastro')
    .digest('hex');
}

/** Token de descadastro (43 caracteres base64url), derivado da chave da linha. */
export function tokenDescadastro(chave: string): string {
  return createHmac('sha256', chaveDoServidor())
    .update(chave)
    .digest('base64url');
}

/** Linha nova (ligada) com a base do descadastro pronta. */
export function novaPreferencia(
  usuarioId: number,
  tipo: TipoRelatorioEmail,
): Pick<
  RelatorioEmailPreferencia,
  | 'usuario_id'
  | 'tipo'
  | 'ativo'
  | 'descadastro_chave'
  | 'descadastro_token_hash'
  | 'desligado_em'
  | 'ultimo_periodo'
  | 'ultimo_envio_em'
> {
  const chave = gerarToken();
  return {
    usuario_id: usuarioId,
    tipo,
    ativo: true,
    descadastro_chave: chave,
    descadastro_token_hash: hashToken(tokenDescadastro(chave)),
    desligado_em: null,
    ultimo_periodo: null,
    ultimo_envio_em: null,
  };
}
