import { BadRequestException } from '@nestjs/common';
import type { StatusDesafio } from './turma-desafio.entity';

/**
 * Regras do desafio da semana, sem I/O. O relógio (`agora`) vem sempre da
 * aplicação. A semana vai de segunda 00:00 a domingo 23:59:59 no calendário
 * de Brasília; o fim é guardado como a segunda seguinte 00:00 (exclusivo).
 */
export const META_MIN = 5;
export const META_MAX = 500;
/** Partidas de um mesmo aluno que contam para a turma em cada desafio. */
export const TETO_POR_ALUNO = 5;
/** Semanas à frente que o professor pode escolher além da atual. */
export const SEMANAS_A_FRENTE = 4;
/**
 * Folga antes de declarar "não batido": partida enviada no domingo à noite
 * ainda pode estar sendo confirmada (o arcade concilia pendentes a cada 30 s).
 */
export const FOLGA_FECHAMENTO_MS = 15 * 60 * 1000;

const FUSO = 'America/Sao_Paulo';
const DIA_MS = 24 * 60 * 60 * 1000;
const DATA = /^(\d{4})-(\d{2})-(\d{2})$/;

export type SituacaoDesafio =
  | 'agendado'
  | 'em_andamento'
  | 'concluido'
  | 'nao_batido'
  | 'cancelado';

export interface DesafioParaRegras {
  status: StatusDesafio;
  meta: number;
  comeca_em: Date;
  termina_em: Date;
}

interface PartesSP {
  ano: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
  segundo: number;
}

function partesSP(data: Date): PartesSP {
  const valores = new Intl.DateTimeFormat('en-US', {
    timeZone: FUSO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(data);
  const parte = (tipo: string) =>
    Number(valores.find((item) => item.type === tipo)?.value ?? 0);
  return {
    ano: parte('year'),
    mes: parte('month'),
    dia: parte('day'),
    hora: parte('hour'),
    minuto: parte('minute'),
    segundo: parte('second'),
  };
}

/** Diferença (ms) entre o relógio de Brasília e o UTC naquele instante (ex.: -3 h). */
function deslocamentoSP(instante: number): number {
  const p = partesSP(new Date(instante));
  const comoUtc = Date.UTC(
    p.ano,
    p.mes - 1,
    p.dia,
    p.hora,
    p.minuto,
    p.segundo,
  );
  return comoUtc - Math.floor(instante / 1000) * 1000;
}

function lerDia(texto: string): number {
  const m = DATA.exec(texto);
  if (!m) return NaN;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(ms);
  // Recusa 2026-02-31 e afins (Date.UTC "transborda" para o mês seguinte).
  return d.getUTCFullYear() === Number(m[1]) &&
    d.getUTCMonth() === Number(m[2]) - 1 &&
    d.getUTCDate() === Number(m[3])
    ? ms
    : NaN;
}

function formatarDia(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Meia-noite de Brasília daquele dia, como instante UTC (sem supor -03:00 fixo). */
export function meiaNoiteSP(dia: string): Date {
  const base = lerDia(dia);
  if (Number.isNaN(base)) throw new BadRequestException('Data inválida');
  let instante = base - deslocamentoSP(base);
  // Segunda passada cobre a troca de fuso entre o palpite e o resultado.
  instante = base - deslocamentoSP(instante);
  return new Date(instante);
}

/** Segunda-feira (`YYYY-MM-DD`) da semana de `agora` no calendário de Brasília. */
export function segundaDaSemana(agora: Date): string {
  const p = partesSP(agora);
  const hoje = Date.UTC(p.ano, p.mes - 1, p.dia);
  const diaDaSemana = new Date(hoje).getUTCDay(); // 0 = domingo
  return formatarDia(hoje - ((diaDaSemana + 6) % 7) * DIA_MS);
}

export function somarDias(dia: string, dias: number): string {
  return formatarDia(lerDia(dia) + dias * DIA_MS);
}

export function ehSegunda(dia: string): boolean {
  const ms = lerDia(dia);
  return !Number.isNaN(ms) && new Date(ms).getUTCDay() === 1;
}

/** Início (segunda 00:00) e fim exclusivo (segunda seguinte 00:00) da semana, em Brasília. */
export function limitesDaSemana(semanaInicio: string): {
  inicio: Date;
  fim: Date;
} {
  return {
    inicio: meiaNoiteSP(semanaInicio),
    fim: meiaNoiteSP(somarDias(semanaInicio, 7)),
  };
}

/** Semana atual e as próximas quatro. */
export function semanasDisponiveis(agora: Date): string[] {
  const atual = segundaDaSemana(agora);
  return Array.from({ length: SEMANAS_A_FRENTE + 1 }, (_, i) =>
    somarDias(atual, 7 * i),
  );
}

/** "07/12 a 13/12" (segunda a domingo). */
export function rotuloDaSemana(semanaInicio: string): string {
  const curto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
  return `${curto(semanaInicio)} a ${curto(somarDias(semanaInicio, 6))}`;
}

/**
 * Semana escolhida precisa ser uma segunda entre a atual e +4 semanas. Na
 * semana atual o desafio começa agora: partida jogada antes de ele existir
 * não conta (mesma regra das tarefas com prazo).
 */
export function validarSemana(
  semanaInicio: string,
  agora: Date,
): { comecaEm: Date; terminaEm: Date } {
  if (!ehSegunda(semanaInicio))
    throw new BadRequestException('Escolha a segunda-feira da semana');
  if (!semanasDisponiveis(agora).includes(semanaInicio))
    throw new BadRequestException(
      `Escolha esta semana ou uma das próximas ${SEMANAS_A_FRENTE}`,
    );
  const { inicio, fim } = limitesDaSemana(semanaInicio);
  const agoraS = new Date(Math.floor(agora.getTime() / 1000) * 1000);
  return {
    comecaEm: inicio.getTime() < agoraS.getTime() ? agoraS : inicio,
    terminaEm: fim,
  };
}

export function validarMeta(meta: number): void {
  if (!Number.isInteger(meta) || meta < META_MIN || meta > META_MAX)
    throw new BadRequestException(
      `A meta precisa ficar entre ${META_MIN} e ${META_MAX} partidas`,
    );
}

/** Duas partidas por aluno ativo, dentro dos limites. */
export function metaSugerida(alunosAtivos: number): number {
  return Math.min(META_MAX, Math.max(META_MIN, 2 * alunosAtivos));
}

/** Quanto um aluno contribui: no máximo 5 partidas por desafio. */
export function contribuicao(partidas: number): number {
  return Math.max(0, Math.min(TETO_POR_ALUNO, Math.floor(partidas)));
}

/** Total da turma: soma das partidas de cada aluno, com o teto por aluno. */
export function somarComTeto(partidasPorAluno: Iterable<number>): number {
  let total = 0;
  for (const partidas of partidasPorAluno) total += contribuicao(partidas);
  return total;
}

export function percentual(total: number, meta: number): number {
  return meta > 0 ? Math.min(100, Math.round((total / meta) * 100)) : 0;
}

/**
 * Transição de um desafio em andamento: `concluido` quando o total alcança a
 * meta (mesmo avaliado depois do fim, contando só a semana); `nao_batido`
 * passado o fim mais a folga. Qualquer outro status é final: `null` (idempotente).
 */
export function proximoStatus(
  desafio: DesafioParaRegras,
  total: number,
  agora: Date,
): 'concluido' | 'nao_batido' | null {
  if (desafio.status !== 'em_andamento') return null;
  if (desafio.comeca_em.getTime() > agora.getTime()) return null;
  if (total >= desafio.meta) return 'concluido';
  if (agora.getTime() >= desafio.termina_em.getTime() + FOLGA_FECHAMENTO_MS)
    return 'nao_batido';
  return null;
}

/** Momento gravado da conclusão: nunca depois do fim da semana. */
export function momentoDaConclusao(terminaEm: Date, agora: Date): Date {
  const ultimo = terminaEm.getTime() - 1000;
  return new Date(Math.min(Math.floor(agora.getTime() / 1000) * 1000, ultimo));
}

export function situacaoDe(
  desafio: DesafioParaRegras,
  agora: Date,
): SituacaoDesafio {
  if (desafio.status !== 'em_andamento') return desafio.status;
  return desafio.comeca_em.getTime() > agora.getTime()
    ? 'agendado'
    : 'em_andamento';
}

/** Meta só muda antes de a semana começar. */
export function podeEditarMeta(
  desafio: DesafioParaRegras,
  agora: Date,
): boolean {
  return (
    desafio.status === 'em_andamento' &&
    desafio.comeca_em.getTime() > agora.getTime()
  );
}

/** Cancela enquanto não terminou (agendado ou em andamento, sem resultado). */
export function podeCancelar(desafio: DesafioParaRegras, agora: Date): boolean {
  return (
    desafio.status === 'em_andamento' &&
    desafio.termina_em.getTime() > agora.getTime()
  );
}
