import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { Repository } from 'typeorm';
import { ArcadeGame, ArcadeGameType } from './entities/arcade-game.entity';
import { DataItem, DataLevel } from './entities/data-item.entity';
import { RedisService } from '../redis/redis.service';
import { TokenService } from './token.service';
import { GameHandler } from './games/game-handler';
import { QuizRelampagoHandler } from './games/quiz-relampago.handler';
import { PhishingHandler } from './games/phishing.handler';
import { DataClassifyHandler } from './games/data-classify.handler';
import { PalavraRunService } from './palavra-run.service';
import { PalavraGuessDto, SubmitRunDto } from './dto/arcade.dto';
import { ArcadeSubmissionService } from './arcade-submission.service';
import { CompanyFeaturesService } from '../common/features/company-features.service';
import { NivelJogoService } from './nivel/nivel-jogo.service';
import {
  DificuldadePartida,
  NOME_DO_NIVEL,
  ehJogoComNivel,
} from './nivel/nivel-regras';
const RUN_TTL_SECONDS = 30 * 60;
interface StoredRun {
  usuario_id: number;
  slug: string;
  game_type: ArcadeGameType;
  xp_base: number;
  answerKey: unknown;
}
/** O que o aluno vê do nível: número e nome ("Nível 2 · Médio"). */
export function nivelVisivel(dificuldade: DificuldadePartida) {
  return { nivel: dificuldade.nivel, nome: NOME_DO_NIVEL[dificuldade.nivel] };
}

@Injectable()
export class ArcadeService implements OnModuleInit {
  private readonly logger = new Logger(ArcadeService.name);
  constructor(
    @Inject('ARCADE_GAME_REPOSITORY')
    private readonly gameRepository: Repository<ArcadeGame>,
    private readonly redisService: RedisService,
    private readonly tokenService: TokenService,
    private readonly quizHandler: QuizRelampagoHandler,
    private readonly phishingHandler: PhishingHandler,
    private readonly dataClassifyHandler: DataClassifyHandler,
    @Inject('DATA_ITEM_REPOSITORY')
    private readonly dataItemRepository: Repository<DataItem>,
    private readonly companyFeatures: CompanyFeaturesService,
    private readonly submissions: ArcadeSubmissionService,
    private readonly palavra: PalavraRunService,
    private readonly niveis: NivelJogoService,
  ) {}
  async onModuleInit() {
    const seeds: Partial<ArcadeGame>[] = [
      {
        slug: 'quiz-relampago',
        game_type: ArcadeGameType.QUIZ,
        title: 'Quiz Relampago',
        description: 'Rodada cronometrada de perguntas rapidas de seguranca.',
        tag: 'Rodada rapida',
        xp_base: 100,
        color: '#1a9fd8',
        color_dark: '#1478a3',
        image: '/challenges/quiz-relampago.svg',
        active: true,
      },
      {
        slug: 'caca-phishing',
        game_type: ArcadeGameType.PHISHING,
        title: 'Caca ao Phishing',
        description:
          'Analise mensagens e decida: confiar ou denunciar o golpe.',
        tag: 'Analise',
        xp_base: 120,
        color: '#e0555f',
        color_dark: '#b23b44',
        image: '/challenges/caca-phishing.svg',
        active: true,
      },
      {
        slug: 'classificacao-dados',
        game_type: ArcadeGameType.DATA_CLASSIFY,
        title: 'Classificacao de Dados',
        description:
          'Classifique cada informacao pelo nivel de sigilo correto.',
        tag: 'Classificacao',
        xp_base: 110,
        color: '#2e9e6b',
        color_dark: '#237a52',
        image: '/challenges/classificacao-dados.svg',
        active: true,
      },
      {
        slug: 'termotech',
        game_type: ArcadeGameType.PALAVRA,
        title: 'Termo Tech',
        description: 'Decifre a palavra de tecnologia do dia em 6 tentativas.',
        tag: 'Puzzle diario',
        xp_base: 120,
        color: '#1a9fd8',
        color_dark: '#1478a3',
        image: '/challenges/termotech.png',
        active: true,
      },
    ];
    // O jogo "worldmap" (Mapa de Treinamento) foi descontinuado junto com o
    // prototipo do mapa. Remove o registro caso ja tenha sido semeado, para
    // nao servir um card que aponta para arte inexistente.
    await this.gameRepository.delete({ slug: 'worldmap' });
    for (const seed of seeds) {
      const existing = await this.gameRepository.findOne({
        where: { slug: seed.slug },
      });
      if (!existing) {
        await this.gameRepository.save(this.gameRepository.create(seed));
      } else if (!existing.image && seed.image) {
        existing.image = seed.image;
        await this.gameRepository.save(existing);
      }
    }
    await this.promotePalavra();
    await this.seedDataItems();
  }
  /**
   * A Palavra Secreta deixou de ser `client_only`. A migração 1794960000000 faz a troca;
   * aqui só cobre bancos com synchronize (enum já atualizado) em que ela ainda não rodou.
   * Só atualiza quando o enum já aceita `palavra`, para nunca gravar valor inválido.
   */
  private async promotePalavra() {
    try {
      const [column] = await this.gameRepository.query<Array<{ type: string }>>(
        "SELECT COLUMN_TYPE AS type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'arcade_game' AND COLUMN_NAME = 'game_type'",
      );
      if (!column?.type.includes(`'${ArcadeGameType.PALAVRA}'`)) {
        this.logger.warn(
          'Palavra Secreta aguardando a migração ArcadePalavraServidor1794960000000',
        );
        return;
      }
      await this.gameRepository.update(
        { slug: 'termotech', game_type: ArcadeGameType.CLIENT_ONLY },
        { game_type: ArcadeGameType.PALAVRA },
      );
    } catch {
      this.logger.warn('Não foi possível atualizar o tipo da Palavra Secreta');
    }
  }
  private async seedDataItems() {
    const count = await this.dataItemRepository.count();
    if (count > 0) return;
    const items: Partial<DataItem>[] = [
      {
        label: 'Aviso da feira de ciências no mural da turma',
        correct_level: DataLevel.PUBLICO,
        explanation: 'O aviso foi feito para toda a comunidade da escola.',
      },
      {
        label: 'Lista de tarefas do grupo para o trabalho',
        correct_level: DataLevel.INTERNO,
        explanation:
          'É uma combinação do grupo e deve ficar entre os participantes.',
      },
      {
        label: 'Endereço e telefone de um colega',
        correct_level: DataLevel.CONFIDENCIAL,
        explanation:
          'Dados pessoais só devem ser vistos por quem precisa deles.',
      },
      {
        label: 'Senha secreta do baú da equipe',
        correct_level: DataLevel.SECRETO,
        explanation:
          'Uma senha deve ficar em segredo e nunca ser compartilhada.',
      },
      {
        label: 'Cardápio da merenda desta semana',
        correct_level: DataLevel.PUBLICO,
        explanation: 'A escola pode divulgar o cardápio para todos.',
      },
      {
        label: 'Resultado da votação da turma antes do anúncio',
        correct_level: DataLevel.CONFIDENCIAL,
        explanation:
          'O resultado ainda não foi anunciado; espere a divulgação oficial.',
      },
      {
        label: 'Código secreto para abrir a sala de jogos',
        correct_level: DataLevel.SECRETO,
        explanation:
          'Quem conhece o código consegue entrar; mantenha-o protegido.',
      },
      {
        label: 'Plano da apresentação do grupo',
        correct_level: DataLevel.INTERNO,
        explanation:
          'O plano é para as pessoas que estão preparando a apresentação.',
      },
    ];
    await this.dataItemRepository.save(
      items.map((i) => this.dataItemRepository.create(i)),
    );
  }
  private handlerFor(type: ArcadeGameType): GameHandler {
    switch (type) {
      case ArcadeGameType.QUIZ:
        return this.quizHandler;
      case ArcadeGameType.PHISHING:
        return this.phishingHandler;
      case ArcadeGameType.DATA_CLASSIFY:
        return this.dataClassifyHandler;
      default:
        throw new BadRequestException('Jogo ainda não disponível.');
    }
  }
  /** Tamanho da rodada vindo do handler; sem handler (client_only ou tipo novo), fica sem número em vez de derrubar a lista. */
  private roundSizeFor(
    type: ArcadeGameType,
    dificuldade?: DificuldadePartida,
  ): number | undefined {
    switch (type) {
      case ArcadeGameType.QUIZ:
      case ArcadeGameType.PHISHING:
      case ArcadeGameType.DATA_CLASSIFY: {
        const handler = this.handlerFor(type);
        return dificuldade && handler.roundSizeFor
          ? handler.roundSizeFor(dificuldade)
          : handler.roundSize;
      }
      default:
        return undefined;
    }
  }
  /** Tempo da rodada no nível do aluno, só em jogos com relógio (Quiz Relâmpago). */
  private roundSecondsFor(
    type: ArcadeGameType,
    dificuldade?: DificuldadePartida,
  ): { roundSeconds?: number } {
    if (type !== ArcadeGameType.QUIZ || !dificuldade) return {};
    const seconds = this.quizHandler.roundSecondsFor?.(dificuldade);
    return seconds === undefined ? {} : { roundSeconds: seconds };
  }
  /** Jogos com nível adaptativo (J8): o nível vem sempre do servidor. */
  private temNivel(game: ArcadeGame): boolean {
    return (
      game.game_type !== ArcadeGameType.CLIENT_ONLY && ehJogoComNivel(game.slug)
    );
  }
  async listGames(usuario_id: number) {
    const parameters = await this.companyFeatures.forUser(usuario_id);
    const games = (
      await this.gameRepository.find({ where: { active: true } })
    ).filter((game) =>
      parameters.enabledGames.some((slug) => slug === game.slug),
    );
    const niveis = await this.niveis.dificuldades(
      usuario_id,
      games.filter((game) => this.temNivel(game)).map((game) => game.slug),
    );
    return games.map((g) => {
      const dificuldade = niveis.get(g.slug);
      return {
        slug: g.slug,
        title: g.title,
        description: g.description,
        tag: g.tag,
        xp: g.xp_base,
        status: 'AVAILABLE' as const,
        color: g.color,
        colorDark: g.color_dark,
        image: g.image?.startsWith('s3://') ? null : g.image,
        gameType: g.game_type,
        roundSize: this.roundSizeFor(g.game_type, dificuldade),
        ...this.roundSecondsFor(g.game_type, dificuldade),
        ...(dificuldade ? { nivel: nivelVisivel(dificuldade) } : {}),
      };
    });
  }
  getTokens(usuario_id: number) {
    return this.tokenService.getState(usuario_id);
  }
  private runKey(usuario_id: number, runId: string): string {
    return `arcade-run:${usuario_id}:${runId}`;
  }
  async start(usuario_id: number, slug: string) {
    await this.companyFeatures.requireGame(usuario_id, slug);
    const game = await this.gameRepository.findOne({
      where: { slug, active: true },
    });
    if (!game) {
      throw new NotFoundException('Jogo não encontrado ou indisponível.');
    }
    if (game.game_type === ArcadeGameType.CLIENT_ONLY) {
      throw new BadRequestException('Este jogo não usa fichas.');
    }
    // O nível da partida é decidido aqui, nunca pelo cliente (J8).
    const dificuldade = this.temNivel(game)
      ? await this.niveis.dificuldade(usuario_id, game.slug)
      : null;
    // Diária e sem ficha: devolve a partida do dia e conclui recompensa pendente.
    if (game.game_type === ArcadeGameType.PALAVRA)
      return this.palavra.start(usuario_id, game, dificuldade);
    const tokens = await this.tokenService.getState(usuario_id);
    if (tokens.balance <= 0) {
      const secs = tokens.nextRegenInSeconds;
      throw new ForbiddenException(
        `Sem tentativas no momento. Proxima em ${Math.ceil(secs / 60)} min.`,
      );
    }
    const gameInfo = {
      slug: game.slug,
      title: game.title,
      gameType: game.game_type,
    };
    const handler = this.handlerFor(game.game_type);
    // Repetir o start não sorteia outra partida: devolve a aberta do mesmo jogo (M2).
    const run = await this.submissions.openOrCreate(
      usuario_id,
      game,
      () => handler.buildRun(usuario_id, dificuldade ?? undefined),
      dificuldade,
    );
    const nivel = run.dificuldade ? nivelVisivel(run.dificuldade) : undefined;
    if (run.answerKey === undefined)
      return {
        runId: run.runId,
        game: gameInfo,
        payload: run.payload,
        tokens,
        ...(nivel ? { nivel } : {}),
      };
    const runId = run.runId;
    const stored: StoredRun = {
      usuario_id,
      slug: game.slug,
      game_type: game.game_type,
      xp_base: game.xp_base,
      answerKey: run.answerKey,
    };
    try {
      await this.redisService.set(
        this.runKey(usuario_id, runId),
        JSON.stringify(stored),
        RUN_TTL_SECONDS,
      );
    } catch {
      /* A partida já é durável em SQL; este cache é só compatibilidade. */
    }
    return {
      runId,
      game: gameInfo,
      payload: run.payload,
      tokens,
      ...(nivel ? { nivel } : {}),
    };
  }
  submit(usuario_id: number, runId: string, dto: SubmitRunDto) {
    return this.submissions.submit(usuario_id, runId, dto);
  }
  guess(usuario_id: number, runId: string, dto: PalavraGuessDto) {
    return this.palavra.guess(usuario_id, runId, dto);
  }
}
