import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TurmaAcessoService } from '../../turma/turma-acesso.service';
import { UsuarioAtividadeService } from '../usuarios/usuario-atividade.service';
import { ConvitesService } from '../convites.service';
import { pode } from '../../auth/permissoes';

type Linha = Record<string, unknown>;
const num = (valor: unknown) => Number(valor ?? 0);
const texto = (valor: unknown) => (typeof valor === 'string' ? valor : null);
const data = (valor: unknown) =>
  valor instanceof Date ? valor.toISOString() : texto(valor);

const DIAS_PARADO = 7;
const LIMITE_PARADOS = 30;
const MINIMO_TENTATIVAS = 3;
const MAXIMO_CONVITES = 60;

/** Ferramentas do professor sobre a própria turma; o escopo vem de `TurmaAcessoService`. */
@Injectable()
export class TurmaPainelService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly acesso: TurmaAcessoService,
    private readonly atividade: UsuarioAtividadeService,
    private readonly convites: ConvitesService,
  ) {}

  /** `ver`: painel, ficha e relatório; `gerir`: redefinir acesso e convites (sem coordenação). */
  private async turmaDoAtor(
    atorId: number,
    turmaId: number,
    acao: 'ver' | 'exportar' | 'gerir' = 'ver',
  ) {
    const ator = await this.acesso.carregarAtor(atorId);
    if (acao === 'gerir')
      return this.acesso.assertPodeGerirAlunos(ator, turmaId);
    if (acao === 'exportar' && !pode(ator, 'turma.exportar'))
      throw new ForbiddenException('Acesso indisponível');
    return this.acesso.assertPodeVerTurma(ator, turmaId);
  }

  private async alunoDaTurma(turmaId: number, alunoId: number) {
    const [linha] = await this.dataSource.query<Linha[]>(
      'SELECT usuario_id FROM turma_aluno WHERE turma_id = ? AND usuario_id = ?',
      [turmaId, alunoId],
    );
    if (!linha) throw new NotFoundException('Aluno não encontrado nesta turma');
  }

  /** Visão da turma: quem está parado, andamento por aula e onde a turma mais erra. */
  async painel(atorId: number, turmaId: number) {
    const turma = await this.turmaDoAtor(atorId, turmaId);
    const lista = await this.carregarAlunos(turma.id);
    const parados = lista
      .filter(
        (aluno) => aluno.diasParado === null || aluno.diasParado >= DIAS_PARADO,
      )
      .sort((a, b) => (b.diasParado ?? 9999) - (a.diasParado ?? 9999))
      .slice(0, LIMITE_PARADOS);
    const aulas = await this.andamentoPorAula(turma.id, lista.length);
    const comQuiz = aulas
      .filter(
        (aula) =>
          aula.mediaAcerto !== null && aula.tentativasQuiz >= MINIMO_TENTATIVAS,
      )
      .sort((a, b) => (a.mediaAcerto ?? 0) - (b.mediaAcerto ?? 0))
      .slice(0, 3);
    return {
      turma: { id: turma.id, nome: turma.nome },
      totalAlunos: lista.length,
      ativosUltimos7Dias: lista.filter(
        (a) => a.diasParado !== null && a.diasParado < DIAS_PARADO,
      ).length,
      xpMedio: lista.length
        ? Math.round(lista.reduce((soma, a) => soma + a.xp, 0) / lista.length)
        : 0,
      parados,
      aulas,
      aulasComMaisErros: comQuiz,
    };
  }

  /** Alunos ativos e não anonimizados da turma, com XP e dias sem atividade. */
  private async carregarAlunos(turmaId: number) {
    const alunos = await this.dataSource.query<Linha[]>(
      `SELECT u.id, u.name, u.nickname, u.last_seen_at, s.total_points,
              (SELECT MAX(ac.created_at) FROM activity_completion ac
                WHERE ac.usuario_id = u.id AND ac.activity_type <> 'checkin') AS ultima
         FROM turma_aluno ta
         JOIN usuario u ON u.id = ta.usuario_id
         LEFT JOIN usuario_stats s ON s.usuario_id = u.id
        WHERE ta.turma_id = ? AND u.active = 1 AND u.anonimizado_em IS NULL`,
      [turmaId],
    );
    const agora = Date.now();
    return alunos.map((aluno) => {
      const vistos = [aluno.ultima, aluno.last_seen_at]
        .map((valor) =>
          valor ? new Date(valor as string | Date).getTime() : 0,
        )
        .filter(Boolean);
      const ultimo = vistos.length ? Math.max(...vistos) : null;
      return {
        id: num(aluno.id),
        nome: String(aluno.name),
        apelido: texto(aluno.nickname),
        xp: num(aluno.total_points),
        ultimaAtividade: ultimo ? new Date(ultimo).toISOString() : null,
        diasParado: ultimo ? Math.floor((agora - ultimo) / 86400000) : null,
      };
    });
  }

  private async andamentoPorAula(turmaId: number, totalAlunos: number) {
    const aulas = await this.dataSource.query<Linha[]>(
      `SELECT a.id, a.title, m.title AS modulo
         FROM turma_modulo tm
         JOIN modulo m ON m.id = tm.modulo_id AND m.active = 1
         JOIN aula a ON a.modulo_id = m.id AND a.active = 1
        WHERE tm.turma_id = ?
        ORDER BY tm.posicao, a.\`order\`, a.id`,
      [turmaId],
    );
    if (!aulas.length) return [];
    const ids = aulas.map((aula) => num(aula.id));
    const [concluidas, quiz] = await Promise.all([
      this.dataSource.query<Linha[]>(
        `SELECT ua.aula_id, COUNT(*) AS n
           FROM usuario_aula ua JOIN turma_aluno ta ON ta.usuario_id = ua.usuario_id AND ta.turma_id = ?
          WHERE ua.completed = 1 AND ua.aula_id IN (?) GROUP BY ua.aula_id`,
        [turmaId, ids],
      ),
      this.dataSource.query<Linha[]>(
        `SELECT ac.activity_id AS aula_id, COUNT(*) AS n,
                AVG(CAST(JSON_EXTRACT(ac.result, '$.score') AS DECIMAL(6,2))) AS media
           FROM activity_completion ac JOIN turma_aluno ta ON ta.usuario_id = ac.usuario_id AND ta.turma_id = ?
          WHERE ac.activity_type = 'lesson_quiz' AND ac.activity_id IN (?) GROUP BY ac.activity_id`,
        [turmaId, ids],
      ),
    ]);
    const feitas = new Map(
      concluidas.map((row) => [num(row.aula_id), num(row.n)]),
    );
    const notas = new Map(quiz.map((row) => [num(row.aula_id), row]));
    return aulas.map((aula) => {
      const nota = notas.get(num(aula.id));
      return {
        id: num(aula.id),
        titulo: String(aula.title),
        modulo: String(aula.modulo),
        concluiram: feitas.get(num(aula.id)) ?? 0,
        total: totalAlunos,
        mediaAcerto: nota?.media == null ? null : Math.round(num(nota.media)),
        tentativasQuiz: nota ? num(nota.n) : 0,
      };
    });
  }

  /** Linhas do relatório da turma; sem `dadosPessoais`, o aluno aparece só pelo apelido. */
  async relatorioDaTurma(
    atorId: number,
    turmaId: number,
    dadosPessoais: boolean,
  ) {
    const turma = await this.turmaDoAtor(atorId, turmaId, 'exportar');
    const alunos = await this.carregarAlunos(turma.id);
    const concluidas = await this.dataSource.query<Linha[]>(
      `SELECT ua.usuario_id, COUNT(*) AS n FROM usuario_aula ua
         JOIN turma_aluno ta ON ta.usuario_id = ua.usuario_id AND ta.turma_id = ?
        WHERE ua.completed = 1 GROUP BY ua.usuario_id`,
      [turma.id],
    );
    const porAluno = new Map(
      concluidas.map((row) => [num(row.usuario_id), num(row.n)]),
    );
    return {
      turma,
      cabecalho: [
        'Aluno',
        ...(dadosPessoais ? ['Nome'] : []),
        'XP',
        'Aulas concluídas',
        'Última atividade',
        'Dias sem atividade',
      ],
      linhas: alunos.map((a) => [
        a.apelido ?? `Aluno ${a.id}`,
        ...(dadosPessoais ? [a.nome] : []),
        a.xp,
        porAluno.get(a.id) ?? 0,
        a.ultimaAtividade,
        a.diasParado,
      ]),
    };
  }

  /** Ficha de atividade de um aluno da turma, para o professor. */
  async atividadeDoAluno(atorId: number, turmaId: number, alunoId: number) {
    const turma = await this.turmaDoAtor(atorId, turmaId);
    await this.alunoDaTurma(turma.id, alunoId);
    return this.atividade.resumoDoUsuario(turma.empresa_id, alunoId);
  }

  async redefinirAcesso(atorId: number, turmaId: number, alunoId: number) {
    const turma = await this.turmaDoAtor(atorId, turmaId, 'gerir');
    await this.alunoDaTurma(turma.id, alunoId);
    return this.convites.emitirLinkRedefinicaoAlunoDaEmpresa(
      turma.empresa_id,
      atorId,
      alunoId,
    );
  }

  /** Convites de uso único já ligados à turma, para imprimir como folha de acesso. */
  async convitesEmLote(atorId: number, turmaId: number, quantidade: number) {
    const turma = await this.turmaDoAtor(atorId, turmaId, 'gerir');
    const total = Math.min(
      MAXIMO_CONVITES,
      Math.max(1, Math.floor(quantidade)),
    );
    const emitidos: { token: string; expira_em: string | null }[] = [];
    for (let i = 0; i < total; i += 1) {
      const { convite, token } = await this.convites.criarParaEmpresa(
        turma.empresa_id,
        atorId,
        {
          registration_mode: 'school_student',
          turma_id: turma.id,
          validade_dias: 14,
        },
      );
      emitidos.push({
        token,
        expira_em: data((convite as { expires_at?: unknown }).expires_at),
      });
    }
    return { turma: { id: turma.id, nome: turma.nome }, convites: emitidos };
  }
}
