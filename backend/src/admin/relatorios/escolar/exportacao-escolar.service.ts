import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { csvCom } from '../../../common/utils/csv';
import { Between, DataSource } from 'typeorm';
import { pode } from '../../../auth/permissoes';
import { Role } from '../../../auth/roles.enum';
import { TurmaAcessoService } from '../../../turma/turma-acesso.service';
import { TurmaTarefa } from '../../../turma/tarefas/turma-tarefa.entity';
import { conclusoes } from '../../../turma/tarefas/tarefas-progresso';
import { statusNaTurma } from '../../../turma/tarefas/tarefas-regras';
import {
  carregarAlvos,
  tituloDe,
} from '../../../turma/tarefas/tarefas-leitura';
import { AdminAuditService } from '../../admin-audit.service';
import type { Arquivo } from '../relatorios.service';
import {
  formatoDeExportacao,
  pdfDeTabela,
} from '../../../common/pdf/pdf-tabela';
import {
  agrupamento,
  type AlunoExportado,
  type AtividadeComNota,
  type FormatoEscolar,
  type FrequenciaDoAluno,
  nomeDoArquivo,
  notaDaTarefa,
  notaDoQuiz,
  periodoDaExportacao,
  type Periodo,
  planilhaClassroom,
  planilhaMoodle,
  tabelaFrequencia,
  separadorMoodle,
} from './exportacao-escolar.regras';

type Linha = Record<string, unknown>;
const num = (valor: unknown) => Number(valor ?? 0);
const texto = (valor: unknown) => (typeof valor === 'string' ? valor : '');

export interface ConsultaExportacao {
  periodo?: string;
  de?: string;
  ate?: string;
  /** Moodle: `virgula` (padrão) ou `ponto-e-virgula`. */
  separador?: string;
  /** Frequência: `semana` (padrão) ou `mes`. */
  agrupar?: string;
  /** `csv` (padrão) ou `pdf`; PDF só na frequência (Classroom e Moodle são para importar). */
  arquivo?: string;
  /** Relógio da exportação (testes); padrão: agora. */
  agora?: Date;
}

/**
 * Exportações da turma para o sistema da escola (R9): notas no formato do
 * Google Classroom e do Moodle e a frequência de atividade. Levam nome e
 * identificador do aluno, então ficam na auditoria como dados pessoais.
 * Somente leitura, sem travas (TiDB).
 */
@Injectable()
export class ExportacaoEscolarService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly acesso: TurmaAcessoService,
    private readonly auditoria: AdminAuditService,
  ) {}

  async exportar(
    atorId: number,
    turmaId: number,
    formato: FormatoEscolar,
    consulta: ConsultaExportacao,
  ): Promise<Arquivo> {
    // Parâmetros primeiro (400 sem tocar no banco); escopo antes de qualquer dado.
    const periodo = periodoDaExportacao(consulta, consulta.agora ?? new Date());
    const separador =
      formato === 'moodle' ? separadorMoodle(consulta.separador) : ',';
    const modo =
      formato === 'frequencia' ? agrupamento(consulta.agrupar) : 'semana';
    const arquivo = formatoDeExportacao(consulta.arquivo);
    if (arquivo === 'pdf' && formato !== 'frequencia')
      throw new BadRequestException('PDF disponível só para a frequência');
    const ator = await this.acesso.carregarAtor(atorId);
    if (!pode(ator, 'turma.exportar'))
      throw new ForbiddenException('Acesso indisponível');
    const turma = await this.acesso.assertPodeVerTurma(ator, turmaId);

    const alunos = await this.alunos(turma.id);
    let conteudo: string | Buffer;
    if (formato === 'frequencia') {
      const frequencia = await this.frequencia(alunos, periodo);
      const tabela = tabelaFrequencia(alunos, frequencia, periodo, modo);
      const dia = (chave: string) => chave.split('-').reverse().join('/');
      conteudo =
        arquivo === 'pdf'
          ? await pdfDeTabela({
              titulo: `Frequência de atividade · ${turma.nome}`,
              contexto: [
                `De ${dia(periodo.deKey)} a ${dia(periodo.ateKey)} (horário de Brasília), dias com atividade por ${modo === 'mes' ? 'mês' : 'semana'}`,
                'Documento com nomes de alunos: guarde e descarte com cuidado.',
              ],
              ...tabela,
            })
          : csvCom(tabela.cabecalho, tabela.linhas);
    } else {
      const atividades = await this.atividades(turma.id, alunos, periodo);
      conteudo =
        formato === 'classroom'
          ? planilhaClassroom(alunos, atividades)
          : planilhaMoodle(alunos, atividades, separador);
    }

    await this.auditoria.registrar({
      empresaId: turma.empresa_id,
      atorId,
      acao: 'relatorio.exportado',
      alvoTipo: 'relatorio',
      detalhes: {
        tipo: `turma:${turma.id}:${formato}`,
        linhas: alunos.length,
        dados_pessoais: true,
        formato: arquivo,
        periodo: { de: periodo.deKey, ate: periodo.ateKey },
      },
    });
    return {
      nome: nomeDoArquivo(turma.id, formato, periodo, arquivo),
      conteudo,
    };
  }

  /** Alunos ativos e não anonimizados da turma, em ordem de nome. */
  private async alunos(turmaId: number): Promise<AlunoExportado[]> {
    const linhas = await this.dataSource.query<Linha[]>(
      `SELECT u.id, u.name, u.nickname, u.login_code
         FROM turma_aluno ta
         JOIN usuario u ON u.id = ta.usuario_id
        WHERE ta.turma_id = ? AND u.role = ? AND u.active = 1 AND u.anonimizado_em IS NULL
        ORDER BY u.name ASC, u.id ASC`,
      [turmaId, Role.USER],
    );
    return linhas.map((l) => ({
      id: num(l.id),
      nome: texto(l.name),
      apelido: typeof l.nickname === 'string' && l.nickname ? l.nickname : null,
      loginCode:
        typeof l.login_code === 'string' && l.login_code ? l.login_code : null,
    }));
  }

  /**
   * Colunas de nota: cada aula da jornada (acerto do quiz feito no período) e
   * cada tarefa com prazo no período (100 no prazo, 70 com atraso, vazio pendente).
   */
  private async atividades(
    turmaId: number,
    alunos: AlunoExportado[],
    periodo: Periodo,
  ): Promise<AtividadeComNota[]> {
    const ids = alunos.map((a) => a.id);
    const aulas = await this.dataSource.query<Linha[]>(
      `SELECT a.id, a.title
         FROM turma_modulo tm
         JOIN modulo m ON m.id = tm.modulo_id AND m.active = 1
         JOIN aula a ON a.modulo_id = m.id AND a.active = 1
        WHERE tm.turma_id = ?
        ORDER BY tm.posicao, a.\`order\`, a.id`,
      [turmaId],
    );
    const aulaIds = aulas.map((a) => num(a.id));
    const quizzes =
      aulaIds.length && ids.length
        ? await this.dataSource.query<Linha[]>(
            `SELECT ac.usuario_id, ac.activity_id AS aula_id,
                    JSON_UNQUOTE(JSON_EXTRACT(ac.result, '$.score')) AS nota
               FROM activity_completion ac
              WHERE ac.activity_type = 'lesson_quiz' AND ac.activity_id IN (?)
                AND ac.usuario_id IN (?) AND ac.created_at >= ? AND ac.created_at <= ?`,
            [aulaIds, ids, periodo.inicio, periodo.fim],
          )
        : [];
    const porAula = new Map<number, Map<number, number>>(
      aulaIds.map((id) => [id, new Map<number, number>()]),
    );
    for (const q of quizzes) {
      const nota = notaDoQuiz(q.nota);
      if (nota !== null)
        porAula.get(num(q.aula_id))?.set(num(q.usuario_id), nota);
    }
    const deAulas = aulas.map((a) => ({
      titulo: `Aula: ${texto(a.title)}`,
      notas: porAula.get(num(a.id))!,
    }));

    const manager = this.dataSource.manager;
    const tarefas = await manager.getRepository(TurmaTarefa).find({
      where: {
        turma_id: turmaId,
        status: 'aberta',
        prazo: Between(periodo.inicio, periodo.fim),
      },
      order: { prazo: 'ASC', id: 'ASC' },
    });
    const [feitas, alvos] = await Promise.all([
      conclusoes(manager, tarefas, ids),
      carregarAlvos(manager, tarefas),
    ]);
    const deTarefas = tarefas.map((tarefa) => {
      const notas = new Map<number, number>();
      const mapa = feitas.get(tarefa.id);
      for (const id of ids) {
        const nota = notaDaTarefa(
          statusNaTurma(mapa?.get(id), new Date(tarefa.prazo)),
        );
        if (nota !== null) notas.set(id, nota);
      }
      return { titulo: `Tarefa: ${tituloDe(tarefa, alvos)}`, notas };
    });
    return [...deAulas, ...deTarefas];
  }

  /**
   * Dias com atividade (quiz, aula, missão, partida; check-in não conta),
   * aulas concluídas, partidas terminadas e XP ganho no período, por aluno.
   * Os dias saem no fuso da conexão (-03:00, Brasília).
   */
  private async frequencia(
    alunos: AlunoExportado[],
    periodo: Periodo,
  ): Promise<Map<number, FrequenciaDoAluno>> {
    const resultado = new Map<number, FrequenciaDoAluno>(
      alunos.map((a) => [
        a.id,
        { dias: new Set<string>(), aulas: 0, partidas: 0, xp: 0 },
      ]),
    );
    const ids = alunos.map((a) => a.id);
    if (!ids.length) return resultado;
    const janela = [ids, periodo.inicio, periodo.fim];
    const [dias, aulas, partidas, xp] = await Promise.all([
      this.dataSource.query<Linha[]>(
        `SELECT x.usuario_id, DATE_FORMAT(x.quando, '%Y-%m-%d') AS dia
           FROM (
             SELECT usuario_id, created_at AS quando FROM activity_completion
              WHERE activity_type <> 'checkin' AND usuario_id IN (?) AND created_at >= ? AND created_at <= ?
             UNION ALL
             SELECT usuario_id, completed_at FROM usuario_aula
              WHERE completed = 1 AND usuario_id IN (?) AND completed_at >= ? AND completed_at <= ?
             UNION ALL
             SELECT usuario_id, submitted_at FROM arcade_run
              WHERE completed = 1 AND usuario_id IN (?) AND submitted_at >= ? AND submitted_at <= ?
           ) x
          GROUP BY x.usuario_id, dia`,
        [...janela, ...janela, ...janela],
      ),
      this.dataSource.query<Linha[]>(
        `SELECT usuario_id, COUNT(*) AS n FROM usuario_aula
          WHERE completed = 1 AND usuario_id IN (?) AND completed_at >= ? AND completed_at <= ?
          GROUP BY usuario_id`,
        janela,
      ),
      this.dataSource.query<Linha[]>(
        `SELECT usuario_id, COUNT(*) AS n FROM arcade_run
          WHERE completed = 1 AND usuario_id IN (?) AND submitted_at >= ? AND submitted_at <= ?
          GROUP BY usuario_id`,
        janela,
      ),
      this.dataSource.query<Linha[]>(
        `SELECT usuario_id, SUM(xp) AS n FROM activity_completion
          WHERE usuario_id IN (?) AND created_at >= ? AND created_at <= ?
          GROUP BY usuario_id`,
        janela,
      ),
    ]);
    const de = (linha: Linha) => resultado.get(num(linha.usuario_id));
    for (const d of dias) de(d)?.dias.add(String(d.dia));
    for (const a of aulas) {
      const alvo = de(a);
      if (alvo) alvo.aulas = num(a.n);
    }
    for (const p of partidas) {
      const alvo = de(p);
      if (alvo) alvo.partidas = num(p.n);
    }
    for (const x of xp) {
      const alvo = de(x);
      if (alvo) alvo.xp = num(x.n);
    }
    return resultado;
  }
}
