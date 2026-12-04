import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { randomBytes } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { NOTIFICATION_EVENTS } from '../../notification/notification-events';
import { Aula } from '../aula/aula.entity';
import { Coletor } from '../aula-documento/aula-documento.coletor';
import { Modulo, ModuloDifficulty, ModuloType } from '../modulo/modulo.entity';
import { arteAceita, chaveDeArteEnviada } from '../modulo/modulo-arte';
import { S3Service } from '../s3/s3.service';
import { CONTENT_UPLOAD_TYPES, MAX_UPLOAD_BYTES } from '../s3/upload-policy';
import { TurmaModulo } from '../../turma/entities/turma-modulo.entity';
import type {
  ArteModuloDto,
  CriarModuloDto,
  ModuloMetadadosDto,
} from './admin-aulas.dto';
import { AuditoriaAulas } from './admin-aulas.suporte';

const TRILHA = /^[a-z0-9][a-z0-9-]{0,63}$/;
const EXTENSAO: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/** Limpa e confere os campos do módulo. Lança 400 com os campos problemáticos. */
function limparModulo(dto: ModuloMetadadosDto, moduloId: number | null) {
  const c = new Coletor(1);
  const saida: Partial<Modulo> = {};
  if (dto.title !== undefined) {
    saida.title = c.texto(dto.title, 'title', 150);
    if (!saida.title) c.erro('title', 'Informe o nome do módulo');
  }
  if (dto.description !== undefined) {
    saida.description = c.texto(dto.description, 'description', 1000, true);
  }
  if (dto.category !== undefined) {
    saida.category = c.texto(dto.category, 'category', 100);
  }
  if (dto.learning_path !== undefined) {
    if (TRILHA.test(dto.learning_path)) saida.learning_path = dto.learning_path;
    else
      c.erro(
        'learning_path',
        'Trilha inválida: use letras minúsculas, números e hífen',
      );
  }
  if (dto.difficulty !== undefined) saida.difficulty = dto.difficulty;
  if (dto.type !== undefined) saida.type = dto.type;
  if (dto.xp_bonus !== undefined) saida.xp_bonus = dto.xp_bonus;
  if (dto.active !== undefined) saida.active = dto.active;
  if (dto.arte !== undefined) {
    const arte = dto.arte ?? null;
    if (moduloId === null && arte && !arte.startsWith('galeria:')) {
      c.erro('arte', 'Envie a arte depois de criar o módulo');
    } else if (!arteAceita(arte, moduloId ?? 0)) {
      c.erro('arte', 'Arte inválida: escolha da galeria ou envie uma imagem');
    } else {
      saida.thumbnail = arte as string;
    }
  }
  if (c.erros.length) {
    throw new BadRequestException({
      message: 'Revise os dados do módulo',
      erros: c.erros,
    });
  }
  return saida;
}

/** Módulos do construtor: criar, editar, arte, publicar e excluir. Só platform_admin. */
@Injectable()
export class AdminModulosService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly s3: S3Service,
    private readonly auditoria: AuditoriaAulas,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  private async travado(manager: EntityManager, id: number) {
    const modulo = await manager.getRepository(Modulo).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!modulo) throw new NotFoundException('Módulo não encontrado');
    return modulo;
  }

  async detalhe(id: number) {
    const modulo = await this.dataSource
      .getRepository(Modulo)
      .findOne({ where: { id } });
    if (!modulo) throw new NotFoundException('Módulo não encontrado');
    const arteUrl = chaveDeArteEnviada(modulo.thumbnail)
      ? await this.s3
          .generatePresignedGetUrl(modulo.thumbnail)
          .catch(() => null)
      : null;
    return {
      id: modulo.id,
      title: modulo.title,
      description: modulo.description,
      category: modulo.category,
      learning_path: modulo.learning_path,
      difficulty: modulo.difficulty,
      type: modulo.type,
      xp_total: modulo.xp_total,
      xp_bonus: modulo.xp_bonus,
      order: modulo.order,
      active: modulo.active,
      arte: modulo.thumbnail ?? null,
      arte_url: arteUrl,
    };
  }

  async criar(atorId: number, dto: CriarModuloDto) {
    if (!dto.title) throw new BadRequestException('Informe o nome do módulo');
    const dados = limparModulo(dto, null);
    const id = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Modulo);
      const trilha = dados.learning_path ?? 'principal';
      const [linha] = await manager.query<{ fim: number | string | null }[]>(
        'SELECT MAX(`order`) AS fim FROM `modulo` WHERE `learning_path` = ?',
        [trilha],
      );
      const salvo = await repo.save(
        repo.create({
          description: '',
          category: '',
          difficulty: ModuloDifficulty.INICIANTE,
          type: ModuloType.MISTO,
          xp_bonus: 0,
          ...dados,
          learning_path: trilha,
          xp_total: 0,
          order: Number(linha?.fim ?? 0) + 1,
          // Nasce oculto: aparece para os alunos só quando o admin publicar.
          active: false,
        }),
      );
      await this.auditoria.registrar(
        manager,
        atorId,
        'modulo.criado',
        salvo.id,
        { titulo: salvo.title },
        'modulo',
      );
      return salvo.id;
    });
    return this.detalhe(id);
  }

  async atualizar(atorId: number, id: number, dto: ModuloMetadadosDto) {
    const dados = limparModulo(dto, id);
    if (chaveDeArteEnviada(dados.thumbnail)) {
      const head = await this.s3.headObject(dados.thumbnail);
      if (
        !head ||
        !(CONTENT_UPLOAD_TYPES.thumbnail as readonly string[]).includes(
          head.contentType,
        )
      ) {
        throw new BadRequestException({
          message: 'Revise os dados do módulo',
          erros: [
            {
              caminho: 'arte',
              mensagem: 'Arte não encontrada. Envie de novo.',
            },
          ],
        });
      }
    }
    const { publicou, titulo } = await this.dataSource.transaction(
      async (manager) => {
        const atual = await this.travado(manager, id);
        await manager.getRepository(Modulo).update({ id }, dados);
        await this.auditoria.registrar(
          manager,
          atorId,
          'modulo.atualizado',
          id,
          { campos: Object.keys(dados) },
          'modulo',
        );
        return {
          publicou: !atual.active && dados.active === true,
          titulo: dados.title ?? atual.title,
        };
      },
    );
    if (publicou) this.anunciar(id, titulo);
    return this.detalhe(id);
  }

  private anunciar(moduloId: number, titulo: string) {
    try {
      this.events?.emit(NOTIFICATION_EVENTS.moduloPublicado, {
        moduloId,
        titulo,
      });
    } catch {
      // best-effort: o aviso nunca desfaz a publicação
    }
  }

  /** Só módulo vazio e fora de qualquer turma. Com aulas, oculte em vez de excluir. */
  async excluir(atorId: number, id: number): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const modulo = await this.travado(manager, id);
      const [aulas, turmas] = await Promise.all([
        manager.getRepository(Aula).count({ where: { modulo_id: id } }),
        manager.getRepository(TurmaModulo).count({ where: { modulo_id: id } }),
      ]);
      if (aulas > 0 || turmas > 0) {
        throw new ConflictException(
          'Só dá para excluir um módulo sem aulas e fora das turmas. Oculte o módulo em vez de excluir.',
        );
      }
      await manager.getRepository(Modulo).delete({ id });
      await this.auditoria.registrar(
        manager,
        atorId,
        'modulo.excluido',
        id,
        { titulo: modulo.title },
        'modulo',
      );
    });
  }

  /** POST assinado para a arte do módulo; a chave tem sufixo aleatório gerado aqui. */
  async presignArte(id: number, dto: ArteModuloDto) {
    const modulo = await this.dataSource
      .getRepository(Modulo)
      .findOne({ where: { id }, select: { id: true } });
    if (!modulo) throw new NotFoundException('Módulo não encontrado');
    const chave = `modulos/${id}/arte/${randomBytes(12).toString('hex')}.${EXTENSAO[dto.contentType]}`;
    const { url, fields } = await this.s3.generatePresignedUploadPost(
      chave,
      dto.contentType,
      MAX_UPLOAD_BYTES.thumbnail,
    );
    return {
      uploadUrl: url,
      fields,
      chave,
      limiteBytes: MAX_UPLOAD_BYTES.thumbnail,
    };
  }
}
