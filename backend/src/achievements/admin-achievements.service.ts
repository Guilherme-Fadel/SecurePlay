import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, Like } from 'typeorm';
import { AdminAuditService } from '../admin/admin-audit.service';
import { S3Service } from '../conteudo/s3/s3.service';
import { Achievement } from './entities/achievement.entity';
import type { AchievementCategory } from './entities/achievement.entity';
import { UsuarioAchievement } from './entities/usuario-achievement.entity';
import { PrestigeTransaction } from './entities/prestige-transaction.entity';
import { normalizeFilters, paginated } from './collectible-pagination';
import {
  assertRequirement,
  CATEGORY_ICON,
  isUploadedArt,
} from './achievement-editor-rules';
import { applyAchievementFields } from './achievement-fields';
import {
  assertDependentsOrder,
  assertNotReferenced,
  assertPublishable,
} from './achievement-guards';
import { toAdminViews } from './achievement-admin-views';
import type { AchievementAdminView } from './achievement-admin-views';
import {
  AchievementPreviewCounter,
  PreviewResult,
} from './achievement-preview';
import type {
  AchievementInputDto,
  AchievementPreviewDto,
  AchievementStatus,
} from './dto/achievement-admin.dto';

export type { AchievementAdminView };

type AuditAction = 'created' | 'updated' | 'published' | 'archived' | 'deleted';

/** As conquistas são globais da plataforma: não pertencem a nenhuma empresa. */
const PLATFORM_AUDIT_SCOPE = 0;
const LOCK = { mode: 'pessimistic_write' } as const;
const DUPLICATE_SLUG = 'Já existe uma conquista com este identificador.';
/** Campos que o editor muda; a auditoria guarda quais mudaram. */
const TRACKED: ReadonlyArray<keyof Achievement> = [
  'name',
  'description',
  'category',
  'rarity',
  'requirement_type',
  'requirement_value',
  'prerequisite_slug',
  'reward_prestige',
  'tier',
  'order_index',
  'secret',
  'image_url',
];

export interface AchievementFilters {
  page?: number;
  pageSize?: number;
  search?: string;
  category?: AchievementCategory;
  status?: AchievementStatus;
}

/** Corrida entre dois cadastros com o mesmo slug: o índice único decide. */
function asDuplicateSlug(error: unknown) {
  const code = (error as { driverError?: { code?: string } })?.driverError
    ?.code;
  return code === 'ER_DUP_ENTRY'
    ? new ConflictException(DUPLICATE_SLUG)
    : error;
}

/**
 * Editor de conquistas do console (só `platform_admin`). Garantias para quem já
 * ganhou: o slug é fixo (é a chave `achievement:<slug>` do ledger de chaves, que
 * impede pagar duas vezes), a trilha nunca desfaz um desbloqueio e mudar regra ou
 * recompensa só vale para desbloqueios futuros. Desativar esconde do catálogo de
 * quem não ganhou; excluir só quando ninguém ganhou.
 */
@Injectable()
export class AdminAchievementsService {
  private readonly preview = new AchievementPreviewCounter();

  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly audit: AdminAuditService,
    private readonly s3: S3Service,
  ) {}

  private readonly resolveArt = async (art: string | null) => {
    if (!isUploadedArt(art)) return null;
    try {
      return await this.s3.resolveImageUrl(art);
    } catch {
      return null;
    }
  };

  private record(
    manager: EntityManager,
    actorId: number,
    action: AuditAction,
    target: Pick<Achievement, 'id' | 'slug'> & { campos?: string[] },
  ) {
    return this.audit.registrar(
      {
        empresaId: PLATFORM_AUDIT_SCOPE,
        atorId: actorId,
        acao: `achievement.${action}`,
        alvoTipo: 'achievement',
        alvoId: target.id,
        detalhes: target.campos
          ? { slug: target.slug, campos: target.campos }
          : { slug: target.slug },
      },
      manager,
    );
  }

  private async view(manager: EntityManager, achievement: Achievement) {
    const [view] = await toAdminViews(manager, [achievement], this.resolveArt);
    return view;
  }

  async list(filters: AchievementFilters) {
    const { page, pageSize, search } = normalizeFilters({
      page: filters.page,
      pageSize: filters.pageSize,
      search: filters.search,
    });
    const base = {
      ...(filters.category ? { category: filters.category } : {}),
      ...(filters.status ? { active: filters.status === 'active' } : {}),
    };
    const where = search
      ? [
          { ...base, name: Like(`%${search}%`) },
          { ...base, slug: Like(`%${search}%`) },
        ]
      : base;
    const manager = this.dataSource.manager;
    const [rows, total] = await manager
      .getRepository(Achievement)
      .findAndCount({
        where,
        order: { order_index: 'ASC', tier: 'ASC', id: 'ASC' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
    const items = await toAdminViews(manager, rows, this.resolveArt);
    return paginated(items, total, page, pageSize);
  }

  /** Todas as conquistas, enxutas: opções de "conquista anterior" no formulário. */
  async options() {
    const rows = await this.dataSource.getRepository(Achievement).find({
      select: {
        id: true,
        slug: true,
        name: true,
        active: true,
        order_index: true,
        tier: true,
      },
      order: { order_index: 'ASC', tier: 'ASC', id: 'ASC' },
    });
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      active: row.active,
      orderIndex: row.order_index,
      tier: row.tier,
    }));
  }

  /** Nasce como rascunho (inativa): só aparece para os alunos depois de publicar. */
  async create(actorId: number, dto: AchievementInputDto) {
    return this.dataSource
      .transaction(async (manager) => {
        const repository = manager.getRepository(Achievement);
        if (await repository.findOne({ where: { slug: dto.slug } })) {
          throw new ConflictException(DUPLICATE_SLUG);
        }
        const achievement = repository.create({
          slug: dto.slug,
          active: false,
          image_url: null,
          icon: CATEGORY_ICON[dto.category],
        });
        await applyAchievementFields(manager, this.s3, achievement, dto);
        await repository.save(achievement);
        await this.record(manager, actorId, 'created', achievement);
        return this.view(manager, achievement);
      })
      .catch((error: unknown) => {
        throw asDuplicateSlug(error);
      });
  }

  /**
   * Edita a definição. Não toca em `usuario_achievement` nem no ledger: quem já
   * ganhou continua com a conquista e com a recompensa recebida uma única vez.
   */
  async update(actorId: number, id: number, dto: AchievementInputDto) {
    return this.dataSource.transaction(async (manager) => {
      const achievement = await this.find(manager, id);
      if (achievement.slug !== dto.slug) {
        throw new BadRequestException(
          'O identificador não pode ser alterado depois de criado.',
        );
      }
      const before = { ...achievement };
      await applyAchievementFields(manager, this.s3, achievement, dto);
      await assertDependentsOrder(manager, achievement);
      if (achievement.active) await assertPublishable(manager, achievement);
      await manager.getRepository(Achievement).save(achievement);
      const campos = TRACKED.filter(
        (field) => before[field] !== achievement[field],
      );
      await this.record(manager, actorId, 'updated', {
        ...achievement,
        campos,
      });
      return this.view(manager, achievement);
    });
  }

  publish(actorId: number, id: number) {
    return this.setActive(actorId, id, true);
  }

  /** Desativar esconde de quem não ganhou; quem ganhou continua vendo (ver `getTrail`). */
  archive(actorId: number, id: number) {
    return this.setActive(actorId, id, false);
  }

  private setActive(actorId: number, id: number, active: boolean) {
    return this.dataSource.transaction(async (manager) => {
      const achievement = await this.find(manager, id);
      if (active) await assertPublishable(manager, achievement);
      else await assertNotReferenced(manager, achievement, 'desativar');
      achievement.active = active;
      await manager.getRepository(Achievement).save(achievement);
      const action = active ? 'published' : 'archived';
      await this.record(manager, actorId, action, achievement);
      return this.view(manager, achievement);
    });
  }

  /**
   * Exclui só quando nenhum aluno ganhou. Apaga primeiro o progresso de quem não
   * ganhou e confere, com leitura travada, que não sobrou desbloqueio (as linhas
   * travadas não viram "ganhou" no meio) nem lançamento no ledger.
   */
  async remove(actorId: number, id: number) {
    await this.dataSource.transaction(async (manager) => {
      const achievement = await this.find(manager, id);
      await assertNotReferenced(manager, achievement, 'excluir');
      const progress = manager.getRepository(UsuarioAchievement);
      await progress.delete({ achievement_id: id, unlocked: false });
      const winners = await progress
        .createQueryBuilder('ua')
        .setLock('pessimistic_write')
        .where('ua.achievement_id = :id', { id })
        .getCount();
      const paid = await manager.getRepository(PrestigeTransaction).count({
        where: { source_key: `achievement:${achievement.slug}` },
      });
      const earned = Math.max(winners, paid);
      if (earned > 0) {
        throw new ConflictException(
          `${earned} ${earned === 1 ? 'aluno já ganhou' : 'alunos já ganharam'} esta conquista. Desative em vez de excluir.`,
        );
      }
      await manager.getRepository(Achievement).delete({ id });
      await this.record(manager, actorId, 'deleted', achievement);
    });
    return { ok: true };
  }

  async previewCount(dto: AchievementPreviewDto): Promise<PreviewResult> {
    assertRequirement(dto.requirementType, dto.requirementValue);
    let prerequisiteId: number | null = null;
    if (dto.prerequisiteSlug) {
      const prerequisite = await this.dataSource
        .getRepository(Achievement)
        .findOne({
          where: { slug: dto.prerequisiteSlug },
          select: { id: true },
        });
      if (!prerequisite) {
        throw new BadRequestException('Conquista anterior não encontrada.');
      }
      prerequisiteId = prerequisite.id;
    }
    return this.preview.count(this.dataSource.manager, {
      requirementType: dto.requirementType,
      requirementValue: dto.requirementValue,
      prerequisiteId,
    });
  }

  private async find(manager: EntityManager, id: number) {
    const achievement = await manager
      .getRepository(Achievement)
      .findOne({ where: { id }, lock: LOCK });
    if (!achievement) throw new NotFoundException('Conquista não encontrada.');
    return achievement;
  }
}
