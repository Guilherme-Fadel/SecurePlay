import { createHash, createHmac, randomBytes } from 'crypto';
import {
  meiaNoiteSP,
  segundaDaSemana,
  somarDias,
} from '../turma/desafios/desafios-regras';
import type { ResponsavelAluno } from './responsavel-aluno.entity';

/**
 * Regras puras dos responsáveis (P8/R6): e-mail, máscara, tokens e calendário do
 * resumo semanal. Sem I/O; o relógio vem sempre de quem chama.
 */
export const MAX_RESPONSAVEIS = 2;
export const CONFIRMACAO_DIAS = 7;
export const RELATORIO_DIAS = 14;
/** Prévia da gestão: só para conferir agora, não para repassar. */
export const PREVIA_GESTAO_HORAS = 1;
/** Reenvios de confirmação por aluno e dia (horário de Brasília). */
export const REENVIOS_POR_DIA = 3;
/** Cadastros e trocas de e-mail por aluno e dia: evita laço de remover e cadastrar. */
export const CADASTROS_POR_DIA = 6;
/** Hora (Brasília) da segunda-feira a partir da qual o resumo da semana anterior sai. */
export const HORA_RESUMO = 9;
export const DEFAULT_RESPONSAVEIS_EMAIL_DAILY_LIMIT = 80;
/** Confirmações por escola e dia: nenhuma escola esgota sozinha a cota de todas. */
export const DEFAULT_RESPONSAVEIS_EMAIL_ESCOLA_DAILY_LIMIT = 30;

export const RESPONSAVEL_NAO_ENCONTRADO = 'Responsável não encontrado';
export const ALUNO_NAO_ENCONTRADO = 'Aluno não encontrado';
/** Mesma resposta para token inexistente, usado, expirado ou descadastrado. */
export const LINK_INVALIDO = 'Link inválido ou expirado';

const DIA_MS = 24 * 60 * 60 * 1000;
const HORA_MS = 60 * 60 * 1000;
export const FORMATO_TOKEN = /^[A-Za-z0-9_-]{43}$/;
// Endereço simples e conservador: sem espaço, controle, aspas ou sinais de HTML.
const EMAIL =
  /^[a-z0-9.!#$%&*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** Minúsculo e sem espaços nas pontas; `null` quando não é um e-mail aceito. */
export function normalizarEmail(bruto: unknown): string | null {
  if (typeof bruto !== 'string') return null;
  const email = bruto.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL.test(email)) return null;
  const [local, dominio] = email.split('@');
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.'))
    return null;
  if (local.includes('..') || !/\.[a-z]{2,}$/.test(dominio)) return null;
  return email;
}

/** `maria@gmail.com` → `m***@gmail.com`: a lista da gestão nunca mostra o endereço todo. */
export function mascararEmail(email: string): string {
  const arroba = email.lastIndexOf('@');
  if (arroba < 1) return '***';
  return `${email[0]}***${email.slice(arroba)}`;
}

/** 32 bytes aleatórios em base64url (43 caracteres). */
export function gerarToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function chaveDoServidor(): string {
  const base = process.env.JWT_SECRET?.trim();
  if (!base) throw new Error('JWT_SECRET não definido');
  return createHmac('sha256', base)
    .update('responsavel-descadastro')
    .digest('hex');
}

/**
 * Token de descadastro: HMAC da `descadastro_chave` da linha com uma chave do
 * servidor. O mesmo token vale em todos os e-mails do responsável e o banco guarda
 * só o hash dele.
 */
export function tokenDescadastro(chave: string): string {
  return createHmac('sha256', chaveDoServidor())
    .update(chave)
    .digest('base64url');
}

/** Linha nova (pendente, confirmação na fila) com a base do descadastro já pronta. */
export function novoResponsavel(dados: {
  alunoId: number;
  empresaId: number;
  email: string;
  criadoPor: number | null;
}): Partial<ResponsavelAluno> {
  const chave = gerarToken();
  return {
    aluno_id: dados.alunoId,
    empresa_id: dados.empresaId,
    email: dados.email,
    status: 'pendente',
    confirmacao_token_hash: null,
    confirmacao_expira_em: null,
    confirmacao_enviada_em: null,
    confirmado_em: null,
    descadastro_chave: chave,
    descadastro_token_hash: hashToken(tokenDescadastro(chave)),
    descadastrado_em: null,
    ultimo_resumo_semana: null,
    ultimo_resumo_em: null,
    criado_por: dados.criadoPor,
  };
}

export function expiraConfirmacao(agora: Date): Date {
  return new Date(agora.getTime() + CONFIRMACAO_DIAS * DIA_MS);
}

export function expiraRelatorio(
  origem: 'resumo' | 'gestao',
  agora: Date,
): Date {
  return new Date(
    agora.getTime() +
      (origem === 'resumo'
        ? RELATORIO_DIAS * DIA_MS
        : PREVIA_GESTAO_HORAS * HORA_MS),
  );
}

/** Primeiro nome (ou o apelido, se não houver nome): o e-mail nunca leva o nome completo. */
export function primeiroNome(aluno: {
  name?: string | null;
  nickname?: string | null;
}): string {
  const nome = (aluno.name ?? '').trim().split(/\s+/)[0];
  if (nome) return nome.slice(0, 40);
  const apelido = (aluno.nickname ?? '').trim();
  return apelido ? apelido.slice(0, 40) : 'Aluno';
}

export function limiteDiarioEmails(
  bruto: string | undefined = process.env.EMAIL_RESPONSAVEIS_DAILY_LIMIT,
): number {
  const valor = Number(bruto?.trim());
  return Number.isSafeInteger(valor) && valor > 0
    ? valor
    : DEFAULT_RESPONSAVEIS_EMAIL_DAILY_LIMIT;
}

export function limiteDiarioPorEscola(
  bruto: string | undefined = process.env.EMAIL_RESPONSAVEIS_ESCOLA_DAILY_LIMIT,
): number {
  const valor = Number(bruto?.trim());
  return Number.isSafeInteger(valor) && valor > 0
    ? valor
    : DEFAULT_RESPONSAVEIS_EMAIL_ESCOLA_DAILY_LIMIT;
}

/**
 * Semana a resumir: a segunda (`YYYY-MM-DD`) da semana anterior, a partir de
 * segunda 09:00 de Brasília; antes disso, `null` (o resumo desta semana ainda não sai).
 * Quem não coube no limite de segunda recebe nos dias seguintes da mesma semana.
 */
export function semanaDoResumo(agora: Date): string | null {
  const segunda = segundaDaSemana(agora);
  const liberado = meiaNoiteSP(segunda).getTime() + HORA_RESUMO * HORA_MS;
  return agora.getTime() >= liberado ? somarDias(segunda, -7) : null;
}
