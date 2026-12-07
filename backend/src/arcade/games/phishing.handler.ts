import { Injectable, Inject } from '@nestjs/common';
import { Repository } from 'typeorm';
import {
  PhishingDifficulty,
  PhishingSample,
} from '../entities/phishing-sample.entity';
import { GameHandler, GameRun, GameCorrection } from './game-handler';
import { SubmitRunDto } from '../dto/arcade.dto';
import type { DificuldadePartida } from '../nivel/nivel-regras';
const SAMPLE_COUNT = 5;

/**
 * Parâmetros dos Detetives de Mensagens por nível (J8): quantidade de mensagens e as
 * dificuldades do banco (`phishing_sample.difficulty`) que entram no sorteio. Se faltar
 * conteúdo no nível, a rodada completa com o restante (ver `pickSamples`).
 */
export interface ParametrosPhishing {
  amostras: number;
  dificuldades: PhishingDifficulty[];
}

export function parametrosPhishing(d: DificuldadePartida): ParametrosPhishing {
  const { INICIANTE, INTERMEDIARIO, AVANCADO } = PhishingDifficulty;
  if (d.faixa === '6-8')
    return d.nivel === 1
      ? { amostras: 3, dificuldades: [INICIANTE] }
      : { amostras: 4, dificuldades: [INICIANTE, INTERMEDIARIO] };
  if (d.nivel === 1) return { amostras: 4, dificuldades: [INICIANTE] };
  if (d.nivel === 3)
    return { amostras: 6, dificuldades: [INTERMEDIARIO, AVANCADO] };
  return { amostras: SAMPLE_COUNT, dificuldades: [INICIANTE, INTERMEDIARIO] };
}
interface PhishingAnswerKey {
  samples: Record<
    number,
    {
      isPhishing: boolean;
      signals: string[];
      explanation: string;
    }
  >;
  order: number[];
}
@Injectable()
export class PhishingHandler implements GameHandler {
  readonly roundSize = SAMPLE_COUNT;
  constructor(
    @Inject('PHISHING_SAMPLE_REPOSITORY')
    private readonly sampleRepository: Repository<PhishingSample>,
  ) {}
  roundSizeFor(dificuldade: DificuldadePartida): number {
    return parametrosPhishing(dificuldade).amostras;
  }

  /**
   * Antes do J8: níveis liberados conforme o nível de XP do aluno. Só vale quando a
   * partida não traz dificuldade (o arcade sempre traz a do nível adaptativo).
   */
  static difficultiesFor(level: number): PhishingDifficulty[] {
    if (level < 3) return [PhishingDifficulty.INICIANTE];
    if (level < 6)
      return [PhishingDifficulty.INICIANTE, PhishingDifficulty.INTERMEDIARIO];
    return Object.values(PhishingDifficulty);
  }

  private async studentLevel(usuarioId?: number): Promise<number> {
    if (!usuarioId) return Number.MAX_SAFE_INTEGER;
    const rows: { level: number }[] = await this.sampleRepository.manager.query(
      'SELECT level FROM usuario WHERE id = ?',
      [usuarioId],
    );
    return rows[0]?.level ?? Number.MAX_SAFE_INTEGER;
  }

  protected async pickSamples(
    count: number,
    usuarioId?: number,
    difficulties?: PhishingDifficulty[],
  ): Promise<PhishingSample[]> {
    const allowed =
      difficulties ??
      PhishingHandler.difficultiesFor(await this.studentLevel(usuarioId));
    const query = (
      limite: number,
      difficulties?: PhishingDifficulty[],
      excluir: number[] = [],
    ) => {
      const builder = this.sampleRepository
        .createQueryBuilder('s')
        .where('s.active = :active', { active: true });
      if (difficulties)
        builder.andWhere('s.difficulty IN (:...difficulties)', {
          difficulties,
        });
      if (excluir.length)
        builder.andWhere('s.id NOT IN (:...excluir)', { excluir });
      return builder.orderBy('RAND()').limit(limite).getMany();
    };
    const filtered = await query(count, allowed);
    if (filtered.length >= count) return filtered;
    // Pouco conteúdo no nível liberado: mantém os liberados e completa com o restante.
    const escolhidos = filtered.map((s) => s.id);
    const resto = await query(count - filtered.length, undefined, escolhidos);
    return [...filtered, ...resto.filter((s) => !escolhidos.includes(s.id))];
  }
  async buildRun(
    usuarioId?: number,
    dificuldade?: DificuldadePartida,
  ): Promise<GameRun> {
    const params = dificuldade ? parametrosPhishing(dificuldade) : undefined;
    const samples = await this.pickSamples(
      params?.amostras ?? this.roundSize,
      usuarioId,
      params?.dificuldades,
    );
    const key: PhishingAnswerKey = { samples: {}, order: [] };
    for (const s of samples) {
      key.samples[s.id] = {
        isPhishing: s.is_phishing,
        signals: s.signals ?? [],
        explanation: s.explanation,
      };
      key.order.push(s.id);
    }
    const payload = {
      samples: samples.map((s) => ({
        id: s.id,
        kind: s.kind,
        content: s.content,
      })),
    };
    return { payload, answerKey: key };
  }
  correct(answerKey: unknown, dto: SubmitRunDto): GameCorrection {
    const key = answerKey as PhishingAnswerKey;
    const answers = dto.phishingAnswers ?? [];
    const byId = new Map(answers.map((a) => [a.sampleId, a]));
    const total = key.order.length;
    let points = 0;
    // Regra: somente a decisão (seguro/suspeita) pontua. Os sinais marcados
    // nunca tornam uma mensagem errada nem afetam a pontuação.
    const maxPoints = total;
    const items = key.order.map((sid) => {
      const gab = key.samples[sid];
      const ans = byId.get(sid);
      const decisionRight = !!ans && ans.report === gab.isPhishing;
      if (decisionRight) points += 1;
      // Informativo apenas (revisão pedagógica): não influencia pontos/score.
      let signalsRight = false;
      if (gab.isPhishing && gab.signals.length > 0) {
        const marked = new Set(ans?.signals ?? []);
        const expected = new Set(gab.signals);
        const allFound = [...expected].every((s) => marked.has(s));
        const noExtra = [...marked].every((s) => expected.has(s));
        signalsRight = allFound && noExtra;
      } else {
        signalsRight = (ans?.signals?.length ?? 0) === 0;
      }
      return {
        sampleId: sid,
        isPhishing: gab.isPhishing,
        correctSignals: gab.signals,
        decisionRight,
        signalsRight,
        explanation: gab.explanation,
      };
    });
    const score = maxPoints > 0 ? Math.round((points / maxPoints) * 100) : 0;
    return { score, feedback: { total, points, maxPoints, items } };
  }
}
