import { BadRequestException } from '@nestjs/common';

/**
 * Regras das tarefas com prazo, sem I/O. O relógio (`agora`) vem sempre da
 * aplicação, nunca do banco. Atraso só avisa: não tira XP nem bloqueia nada.
 */
export const LIMITE_TAREFAS_ABERTAS = 100;
export const PRAZO_MAXIMO_DIAS = 400;
export const INSTRUCAO_MAX = 280;
export const TITULO_MAX = 120;
/** Folga para o relógio do navegador: "começa agora" enviado alguns segundos atrás. */
export const TOLERANCIA_INICIO_MS = 5 * 60 * 1000;
/** Tarefa atrasada continua na tela do aluno por este tempo depois do prazo. */
export const DIAS_ATRASADA_VISIVEL = 30;
/** Concluídas recentes que o aluno ainda vê (com o selo "feita"). */
export const DIAS_CONCLUIDA_VISIVEL = 7;

const DIA_MS = 24 * 60 * 60 * 1000;

/** Situação de um aluno no acompanhamento do professor. */
export type StatusNaTurma = 'no_prazo' | 'atrasada' | 'pendente';
/** Situação vista pelo próprio aluno: `atrasada` = o prazo passou e ainda não fez. */
export type StatusDoAluno = 'feita' | 'pendente' | 'atrasada';

/** DATETIME sem fração arredonda no MySQL: grava sempre em segundos inteiros. */
export function segundos(data: Date): Date {
  return new Date(Math.floor(data.getTime() / 1000) * 1000);
}

export function lerData(
  texto: string | undefined,
  rotulo: string,
): Date | null {
  if (texto === undefined) return null;
  const data = new Date(texto);
  if (Number.isNaN(data.getTime()))
    throw new BadRequestException(`${rotulo} inválida`);
  return segundos(data);
}

/**
 * Início padrão é agora; um início no passado só é aceito dentro da folga e
 * vira "agora" (jogo jogado antes da tarefa existir não conta).
 */
export function validarDatasNovas(
  comecaEm: Date | null,
  prazo: Date,
  agora: Date,
): { comecaEm: Date; prazo: Date } {
  const agoraS = segundos(agora);
  let inicio = comecaEm ?? agoraS;
  if (inicio.getTime() < agoraS.getTime() - TOLERANCIA_INICIO_MS)
    throw new BadRequestException(
      'O início da tarefa não pode ficar no passado',
    );
  if (inicio < agoraS) inicio = agoraS;
  validarPrazo(inicio, prazo, agora);
  return { comecaEm: inicio, prazo };
}

/** Prazo depois do início, no futuro e no máximo 400 dias à frente. */
export function validarPrazo(comecaEm: Date, prazo: Date, agora: Date): void {
  if (prazo.getTime() <= comecaEm.getTime())
    throw new BadRequestException('O prazo precisa ser depois do início');
  if (prazo.getTime() <= agora.getTime())
    throw new BadRequestException('O prazo precisa estar no futuro');
  if (prazo.getTime() > agora.getTime() + PRAZO_MAXIMO_DIAS * DIA_MS)
    throw new BadRequestException(
      `O prazo pode ser de no máximo ${PRAZO_MAXIMO_DIAS} dias`,
    );
}

/** Texto opcional: aparado, vazio vira `null`; tamanho máximo já checado no DTO. */
export function textoOpcional(texto: string | null | undefined): string | null {
  if (typeof texto !== 'string') return null;
  const limpo = texto.trim();
  return limpo ? limpo : null;
}

/**
 * Professor: feita até o prazo = `no_prazo` (inclusive aula concluída antes da
 * tarefa existir); depois do prazo = `atrasada`; sem conclusão = `pendente`.
 */
export function statusNaTurma(
  feitaEm: Date | null | undefined,
  prazo: Date,
): StatusNaTurma {
  if (!feitaEm) return 'pendente';
  return feitaEm.getTime() <= prazo.getTime() ? 'no_prazo' : 'atrasada';
}

export function statusDoAluno(
  feitaEm: Date | null | undefined,
  prazo: Date,
  agora: Date,
): StatusDoAluno {
  if (feitaEm) return 'feita';
  return agora.getTime() > prazo.getTime() ? 'atrasada' : 'pendente';
}

export interface ContagemTarefa {
  no_prazo: number;
  atrasadas: number;
  pendentes: number;
  total_alunos: number;
}

export function contar(
  alunoIds: number[],
  conclusoes: Map<number, Date>,
  prazo: Date,
): ContagemTarefa {
  const contagem: ContagemTarefa = {
    no_prazo: 0,
    atrasadas: 0,
    pendentes: 0,
    total_alunos: alunoIds.length,
  };
  for (const id of alunoIds) {
    const status = statusNaTurma(conclusoes.get(id), prazo);
    if (status === 'no_prazo') contagem.no_prazo += 1;
    else if (status === 'atrasada') contagem.atrasadas += 1;
    else contagem.pendentes += 1;
  }
  return contagem;
}

/** Aluno vê a tarefa depois do início; atrasada some 30 dias após o prazo; feita fica 7 dias. */
export function visivelParaAluno(
  tarefa: { comeca_em: Date; prazo: Date },
  feitaEm: Date | null | undefined,
  agora: Date,
): boolean {
  if (tarefa.comeca_em.getTime() > agora.getTime()) return false;
  if (feitaEm)
    return (
      feitaEm.getTime() >= agora.getTime() - DIAS_CONCLUIDA_VISIVEL * DIA_MS
    );
  return (
    tarefa.prazo.getTime() >= agora.getTime() - DIAS_ATRASADA_VISIVEL * DIA_MS
  );
}

const FUSO = 'America/Sao_Paulo';

function partes(data: Date) {
  const valores = new Intl.DateTimeFormat('pt-BR', {
    timeZone: FUSO,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(data);
  const parte = (tipo: string) =>
    valores.find((item) => item.type === tipo)?.value ?? '';
  return {
    dia: parte('day'),
    mes: parte('month'),
    ano: parte('year'),
    hora: Number(parte('hour')),
    minuto: parte('minute'),
  };
}

/** "18/11 às 8h" ou "18/11 às 8h30", no horário de Brasília (mesmo formato do console). */
export function formatarPrazo(data: Date): string {
  const { dia, mes, hora, minuto } = partes(data);
  return `${dia}/${mes} às ${hora}h${minuto === '00' ? '' : minuto}`;
}

/** "hoje" ou "amanhã" pelo calendário de Brasília; o lembrete roda até 24 h antes. */
export function quandoVence(prazo: Date, agora: Date): 'hoje' | 'amanhã' {
  const a = partes(agora);
  const p = partes(prazo);
  return a.dia === p.dia && a.mes === p.mes && a.ano === p.ano
    ? 'hoje'
    : 'amanhã';
}

/** Lembrete só para prazo nas próximas 24 h, ainda não lembrado e com tarefa criada antes dessa janela. */
export function precisaLembrete(
  tarefa: {
    status: string;
    comeca_em: Date;
    prazo: Date;
    created_at: Date;
    lembrete_prazo: Date | null;
  },
  agora: Date,
): boolean {
  if (tarefa.status !== 'aberta') return false;
  const prazo = tarefa.prazo.getTime();
  if (prazo <= agora.getTime() || prazo > agora.getTime() + DIA_MS)
    return false;
  if (tarefa.comeca_em.getTime() > agora.getTime()) return false;
  // Tarefa criada já dentro das últimas 24 h do prazo: o aviso de tarefa nova basta.
  if (tarefa.created_at.getTime() > prazo - DIA_MS) return false;
  return !tarefa.lembrete_prazo || tarefa.lembrete_prazo.getTime() !== prazo;
}
