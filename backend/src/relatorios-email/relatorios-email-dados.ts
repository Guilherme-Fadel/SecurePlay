import { DataSource, EntityManager, MoreThanOrEqual } from 'typeorm';
import { Role } from '../auth/roles.enum';
import { TurmaTarefa } from '../turma/tarefas/turma-tarefa.entity';
import { TurmaDesafio } from '../turma/desafios/turma-desafio.entity';
import { alunosAtivos, conclusoes } from '../turma/tarefas/tarefas-progresso';
import { contar as contarTarefa } from '../turma/tarefas/tarefas-regras';
import { nomesDosJogos } from '../turma/desafios/desafios-leitura';
import { limitesDaSemana, somarDias } from '../turma/desafios/desafios-regras';
import { primeiroNome } from '../responsaveis/responsaveis-regras';
import type { TipoRelatorioEmail } from './relatorio-email-preferencia.entity';
import {
  corteSemAtividade,
  MAX_ALUNOS_CITADOS,
} from './relatorios-email-regras';

/**
 * Leituras dos relatórios agendados (R7). Somente leitura e sem travas (TiDB).
 * Do aluno sai só contagem e, no aviso de inatividade ao professor da turma, o
 * primeiro nome ou apelido: nunca nome completo, e-mail ou dado de outra turma.
 */
type Linha = Record<string, unknown>;
const num = (valor: unknown): number => Number(valor ?? 0) || 0;

export interface Destinatario {
  id: number;
  name: string;
  nickname: string | null;
  email: string;
  empresa_id: number;
  escola: string | null;
}

const PAPEL: Record<TipoRelatorioEmail, Role> = {
  semanal_professor: Role.TEACHER,
  mensal_escola: Role.ADMIN,
};

/**
 * Condição de quem ainda deve receber o período: conta ativa da escola, com
 * e-mail confirmado (ou sem exigência), teste não vencido, sem ter desligado e
 * sem marca do período. Professor só com turma ativa da própria escola.
 */
function filtroPendentes(tipo: TipoRelatorioEmail): string {
  const turma =
    tipo === 'semanal_professor'
      ? `AND EXISTS (SELECT 1 FROM turma_professor tp JOIN turma t ON t.id = tp.turma_id
                      WHERE tp.usuario_id = u.id AND t.ativa = 1 AND t.empresa_id = u.empresa_id)`
      : '';
  return `
      FROM usuario u
      LEFT JOIN empresa e ON e.id = u.empresa_id
      LEFT JOIN relatorio_email_preferencia p ON p.usuario_id = u.id AND p.tipo = ?
     WHERE u.role = ? AND u.active = 1 AND u.anonimizado_em IS NULL
       AND u.empresa_id IS NOT NULL AND u.email IS NOT NULL AND u.email <> ''
       AND (u.email_verification_required = 0 OR u.email_verified_at IS NOT NULL)
       AND (u.trial_ends_at IS NULL OR u.trial_ends_at > ?)
       AND (p.usuario_id IS NULL OR (p.ativo = 1 AND (p.ultimo_periodo IS NULL OR p.ultimo_periodo < ?)))
       ${turma}`;
}

/** Próximo lote (por id) de quem ainda não recebeu o período. */
export async function destinatariosPendentes(
  fonte: DataSource | EntityManager,
  tipo: TipoRelatorioEmail,
  periodo: string,
  agora: Date,
  aposId: number,
  lote: number,
): Promise<Destinatario[]> {
  const linhas = await fonte.query<Linha[]>(
    `SELECT u.id, u.name, u.nickname, u.email, u.empresa_id, e.nome AS escola
       ${filtroPendentes(tipo)}
       AND u.id > ?
     ORDER BY u.id ASC
     LIMIT ?`,
    [tipo, PAPEL[tipo], agora, periodo, aposId, lote],
  );
  return linhas.map((l) => ({
    id: num(l.id),
    name: typeof l.name === 'string' ? l.name : '',
    nickname: typeof l.nickname === 'string' ? l.nickname : null,
    email: String(l.email),
    empresa_id: num(l.empresa_id),
    escola: typeof l.escola === 'string' ? l.escola : null,
  }));
}

/** Quantos ainda esperam o período (para o log de adiados pelo orçamento). */
export async function contarPendentes(
  fonte: DataSource | EntityManager,
  tipo: TipoRelatorioEmail,
  periodo: string,
  agora: Date,
): Promise<number> {
  const [linha] = await fonte.query<Linha[]>(
    `SELECT COUNT(*) AS n ${filtroPendentes(tipo)}`,
    [tipo, PAPEL[tipo], agora, periodo],
  );
  return num(linha?.n);
}

export interface TurmaDoProfessor {
  id: number;
  nome: string;
}

/** Turmas ativas da escola em que o professor está vinculado. */
export async function turmasDoProfessor(
  fonte: DataSource | EntityManager,
  professorId: number,
  empresaId: number,
): Promise<TurmaDoProfessor[]> {
  const linhas = await fonte.query<Linha[]>(
    `SELECT t.id, t.nome FROM turma t
       JOIN turma_professor tp ON tp.turma_id = t.id AND tp.usuario_id = ?
      WHERE t.ativa = 1 AND t.empresa_id = ?
      ORDER BY t.ano_letivo DESC, t.nome ASC, t.id ASC`,
    [professorId, empresaId],
  );
  return linhas.map((l) => ({
    id: num(l.id),
    nome: typeof l.nome === 'string' ? l.nome : '',
  }));
}

export interface ResumoSemanalTurma {
  id: number;
  nome: string;
  cadastrados: number;
  ativos: number;
  aulas: number;
  partidas: number;
  certificados: number;
  /** Tarefas com prazo na semana relatada e o placar das entregas (aluno × tarefa). */
  tarefasVencidas: {
    tarefas: number;
    noPrazo: number;
    atrasadas: number;
    pendentes: number;
  };
  /** Tarefas abertas com prazo daqui até o fim da semana atual. */
  tarefasDaSemana: number;
  desafio: { jogo: string; batido: boolean } | null;
  /** Primeiro nome ou apelido de até 5 alunos sem atividade há 14+ dias. */
  semAtividade: string[];
  semAtividadeTotal: number;
}

async function contar(
  fonte: DataSource | EntityManager,
  sql: string,
  parametros: unknown[],
): Promise<number> {
  const [linha] = await fonte.query<Linha[]>(sql, parametros);
  return num(linha?.n);
}

/**
 * Semana da turma (segunda `semana` 00:00 até a segunda seguinte, em Brasília):
 * mesmas regras do acompanhamento do professor (alunos ativos da turma, entregas
 * de tarefa por `statusNaTurma`, desafio pela semana).
 */
export async function resumoSemanalDaTurma(
  manager: EntityManager,
  turma: TurmaDoProfessor,
  empresaId: number,
  semana: string,
  agora: Date,
): Promise<ResumoSemanalTurma> {
  const { inicio, fim } = limitesDaSemana(semana);
  const alunos = await alunosAtivos(manager, turma.id, empresaId);
  const ids = alunos.map((a) => a.id);
  const resumo: ResumoSemanalTurma = {
    id: turma.id,
    nome: turma.nome,
    cadastrados: ids.length,
    ativos: 0,
    aulas: 0,
    partidas: 0,
    certificados: 0,
    tarefasVencidas: { tarefas: 0, noPrazo: 0, atrasadas: 0, pendentes: 0 },
    tarefasDaSemana: 0,
    desafio: null,
    semAtividade: [],
    semAtividadeTotal: 0,
  };

  const atual = limitesDaSemana(somarDias(semana, 7));
  const [tarefas, desafio] = await Promise.all([
    manager.getRepository(TurmaTarefa).find({
      where: {
        turma_id: turma.id,
        status: 'aberta',
        prazo: MoreThanOrEqual(inicio),
      },
      order: { prazo: 'ASC', id: 'ASC' },
      take: 500,
    }),
    manager
      .getRepository(TurmaDesafio)
      .findOne({ where: { turma_id: turma.id, semana_inicio: semana } }),
  ]);
  const vencidas = tarefas.filter(
    (t) => t.prazo >= inicio && t.prazo < fim && t.comeca_em <= agora,
  );
  const desde = agora > atual.inicio ? agora : atual.inicio;
  resumo.tarefasDaSemana = tarefas.filter(
    (t) => t.prazo >= desde && t.prazo < atual.fim,
  ).length;
  if (desafio && desafio.status !== 'cancelado') {
    const nome = (await nomesDosJogos(manager, [desafio.game_key])).get(
      desafio.game_key,
    );
    resumo.desafio = {
      jogo: nome ?? 'Jogo',
      batido: desafio.status === 'concluido',
    };
  }
  if (!ids.length) {
    resumo.tarefasVencidas.tarefas = vencidas.length;
    return resumo;
  }

  const [ativos, aulas, partidas, certificados, ultimas] = await Promise.all([
    contar(
      manager,
      `SELECT COUNT(DISTINCT x.usuario_id) AS n FROM (
         SELECT usuario_id FROM activity_completion
          WHERE usuario_id IN (?) AND activity_type <> 'checkin' AND created_at >= ? AND created_at < ?
         UNION ALL
         SELECT usuario_id FROM usuario_aula
          WHERE usuario_id IN (?) AND completed = 1 AND completed_at >= ? AND completed_at < ?
       ) x`,
      [ids, inicio, fim, ids, inicio, fim],
    ),
    contar(
      manager,
      'SELECT COUNT(*) AS n FROM usuario_aula WHERE usuario_id IN (?) AND completed = 1 AND completed_at >= ? AND completed_at < ?',
      [ids, inicio, fim],
    ),
    contar(
      manager,
      'SELECT COUNT(*) AS n FROM arcade_run WHERE usuario_id IN (?) AND completed = 1 AND submitted_at >= ? AND submitted_at < ?',
      [ids, inicio, fim],
    ),
    contar(
      manager,
      'SELECT COUNT(*) AS n FROM certificado WHERE usuario_id IN (?) AND revogado_em IS NULL AND emitido_em >= ? AND emitido_em < ?',
      [ids, inicio, fim],
    ),
    // Última atividade (mesma regra da gestão: conclusões sem check-in e aulas).
    manager.query<Linha[]>(
      `SELECT ta.usuario_id, ta.entrou_em, MAX(x.quando) AS ultima
         FROM turma_aluno ta
         LEFT JOIN (
           SELECT usuario_id, created_at AS quando FROM activity_completion
            WHERE activity_type <> 'checkin' AND usuario_id IN (?)
           UNION ALL
           SELECT usuario_id, GREATEST(COALESCE(completed_at, last_accessed_at), COALESCE(last_accessed_at, completed_at))
             FROM usuario_aula
            WHERE usuario_id IN (?) AND (completed_at IS NOT NULL OR last_accessed_at IS NOT NULL)
         ) x ON x.usuario_id = ta.usuario_id
        WHERE ta.turma_id = ? AND ta.usuario_id IN (?)
        GROUP BY ta.usuario_id, ta.entrou_em`,
      [ids, ids, turma.id, ids],
    ),
  ]);
  Object.assign(resumo, { ativos, aulas, partidas, certificados });

  if (vencidas.length) {
    const feitas = await conclusoes(manager, vencidas, ids);
    resumo.tarefasVencidas.tarefas = vencidas.length;
    for (const tarefa of vencidas) {
      const placar = contarTarefa(
        ids,
        feitas.get(tarefa.id) ?? new Map(),
        tarefa.prazo,
      );
      resumo.tarefasVencidas.noPrazo += placar.no_prazo;
      resumo.tarefasVencidas.atrasadas += placar.atrasadas;
      resumo.tarefasVencidas.pendentes += placar.pendentes;
    }
  }

  // Sem atividade há 14+ dias, só quem está na turma há pelo menos 14 dias.
  const corte = corteSemAtividade(agora).getTime();
  const tempo = (v: unknown) => (v ? new Date(v as string).getTime() : null);
  const parados = ultimas
    .filter((l) => {
      const entrou = tempo(l.entrou_em);
      const ultima = tempo(l.ultima);
      return (
        entrou !== null &&
        entrou <= corte &&
        (ultima === null || ultima < corte)
      );
    })
    .sort((a, b) => (tempo(a.ultima) ?? 0) - (tempo(b.ultima) ?? 0));
  const porId = new Map(alunos.map((a) => [a.id, a]));
  resumo.semAtividadeTotal = parados.length;
  resumo.semAtividade = parados
    .slice(0, MAX_ALUNOS_CITADOS)
    .map((l) => porId.get(num(l.usuario_id)))
    .filter((a): a is NonNullable<typeof a> => Boolean(a))
    .map((a) => primeiroNome(a));
  return resumo;
}
