import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import { Aula, AulaType, FormatoConteudo } from '../aula/aula.entity';
import { sortAulasByModuleSequence } from '../aula/aula-order';
import { Modulo } from '../modulo/modulo.entity';
import { chaveDeArteEnviada } from '../modulo/modulo-arte';
import { UsuarioAula } from '../usuario-aula/usuario-aula.entity';
import { AulaVersao, StatusVersao } from '../aula-versao/aula-versao.entity';
import { pendenciasPublicacao } from '../aula-documento/aula-documento.publicacao';
import { S3Service } from '../s3/s3.service';
import { CONTENT_UPLOAD_TYPES, MAX_UPLOAD_BYTES } from '../s3/upload-policy';
import {
  AulaMetadadosDto,
  CriarAulaDto,
  MidiaDto,
  OrdemAulasDto,
} from './admin-aulas.dto';
import { modeloInicial } from './modelos-iniciais';
import { habilidadesPorIds, marcasDaVersao } from '../bncc/bncc-marcas';
import {
  AuditoriaAulas,
  aulaTravada,
  limparMetadados,
  rascunhoDa,
  recalcularXpModulo,
  renumerarAulas,
} from './admin-aulas.suporte';

const EXTENSAO: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
};

/** Catálogo do construtor: módulos, aulas, metadados, ordem e envio de mídia. */
@Injectable()
export class AdminAulasService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly s3: S3Service,
    private readonly auditoria: AuditoriaAulas,
  ) {}

  async listarModulos() {
    const modulos = await this.dataSource.getRepository(Modulo).find({
      order: { learning_path: 'ASC', order: 'ASC', id: 'ASC' },
    });
    const aulas = await this.dataSource.getRepository(Aula).find({
      order: { order: 'ASC', id: 'ASC' },
    });
    const rascunhos = await this.dataSource.getRepository(AulaVersao).find({
      where: { status: StatusVersao.RASCUNHO },
      select: { aula_id: true, updated_at: true },
    });
    const comRascunho = new Map(
      rascunhos.map((r) => [r.aula_id, r.updated_at]),
    );
    return Promise.all(
      modulos.map(async (modulo) => ({
        id: modulo.id,
        title: modulo.title,
        arte: modulo.thumbnail ?? null,
        arte_url: chaveDeArteEnviada(modulo.thumbnail)
          ? await this.s3
              .generatePresignedGetUrl(modulo.thumbnail)
              .catch(() => null)
          : null,
        learning_path: modulo.learning_path,
        difficulty: modulo.difficulty,
        order: modulo.order,
        active: modulo.active,
        aulas: sortAulasByModuleSequence(
          aulas.filter((aula) => aula.modulo_id === modulo.id),
        ).map((aula) => ({
          id: aula.id,
          title: aula.title,
          type: aula.type,
          order: aula.order,
          section_name: aula.section_name,
          xp: aula.xp,
          duration: aula.duration,
          active: aula.active,
          formato_conteudo: aula.formato_conteudo,
          publicada: aula.versao_publicada_id !== null,
          rascunho_atualizado_em: comRascunho.get(aula.id) ?? null,
        })),
      })),
    );
  }

  async criarAula(atorId: number, dto: CriarAulaDto) {
    if (!dto.title || !dto.type) {
      throw new BadRequestException('Informe o título e o formato da aula');
    }
    const dados = limparMetadados(dto);
    const aulaId = await this.dataSource.transaction(async (manager) => {
      const modulo = await manager.getRepository(Modulo).findOne({
        where: { id: dto.modulo_id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!modulo) throw new NotFoundException('Módulo não encontrado');

      const repo = manager.getRepository(Aula);
      const existentes = sortAulasByModuleSequence(
        await repo.find({ where: { modulo_id: modulo.id } }),
      );
      const fim = existentes.reduce((max, a) => Math.max(max, a.order), 0);
      const aula = await repo.save(
        repo.create({
          ...dados,
          modulo_id: modulo.id,
          order: fim + 1,
          active: false,
          formato_conteudo: FormatoConteudo.BLOCOS,
          versao_publicada_id: null,
        }),
      );
      if (dto.posicao && dto.posicao <= existentes.length) {
        const ids = existentes.map((a) => a.id);
        ids.splice(dto.posicao - 1, 0, aula.id);
        await renumerarAulas(manager, ids);
      }
      await manager.getRepository(AulaVersao).save({
        aula_id: aula.id,
        status: StatusVersao.RASCUNHO,
        conteudo: modeloInicial(dto.type as AulaType),
        revisao: 1,
        criado_por_id: atorId,
      });
      await recalcularXpModulo(manager, modulo.id);
      await this.auditoria.registrar(manager, atorId, 'aula.criada', aula.id, {
        modulo_id: modulo.id,
        titulo: aula.title,
      });
      return aula.id;
    });
    return this.detalhe(aulaId);
  }

  async detalhe(aulaId: number) {
    const manager = this.dataSource.manager;
    const aula = await manager
      .getRepository(Aula)
      .findOne({ where: { id: aulaId } });
    if (!aula) throw new NotFoundException('Aula não encontrada');
    const rascunho = await rascunhoDa(manager, aulaId);
    const publicada = aula.versao_publicada_id
      ? await manager.getRepository(AulaVersao).findOne({
          where: { id: aula.versao_publicada_id, aula_id: aulaId },
          select: {
            id: true,
            numero: true,
            publicado_em: true,
            publicado_por_id: true,
          },
        })
      : null;
    return {
      aula: {
        id: aula.id,
        modulo_id: aula.modulo_id,
        title: aula.title,
        description: aula.description,
        type: aula.type,
        xp: aula.xp,
        duration: aula.duration,
        order: aula.order,
        section_name: aula.section_name,
        active: aula.active,
        formato_conteudo: aula.formato_conteudo,
      },
      rascunho: rascunho
        ? {
            revisao: rascunho.revisao,
            documento: rascunho.conteudo,
            updated_at: rascunho.updated_at,
            bncc: await habilidadesPorIds(
              manager,
              await marcasDaVersao(manager, rascunho.id),
            ),
          }
        : null,
      publicada: publicada
        ? {
            numero: publicada.numero,
            publicado_em: publicada.publicado_em,
            publicado_por_id: publicada.publicado_por_id,
            bncc: await habilidadesPorIds(
              manager,
              await marcasDaVersao(manager, publicada.id),
            ),
          }
        : null,
      pendencias: rascunho ? pendenciasPublicacao(rascunho.conteudo) : [],
    };
  }

  async atualizarMetadados(
    atorId: number,
    aulaId: number,
    dto: AulaMetadadosDto,
  ) {
    const dados = limparMetadados(dto);
    await this.dataSource.transaction(async (manager) => {
      const aula = await aulaTravada(manager, aulaId);
      await manager.getRepository(Aula).update({ id: aulaId }, dados);
      if (dados.xp !== undefined) {
        await recalcularXpModulo(manager, aula.modulo_id);
      }
      await this.auditoria.registrar(
        manager,
        atorId,
        'aula.metadados',
        aulaId,
        {
          campos: Object.keys(dados),
        },
      );
    });
    return this.detalhe(aulaId);
  }

  /** Só apaga aula que nunca foi publicada nem acessada por alunos. */
  async excluir(atorId: number, aulaId: number): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const aula = await aulaTravada(manager, aulaId);
      const usada = await manager
        .getRepository(UsuarioAula)
        .count({ where: { aula_id: aulaId } });
      if (aula.versao_publicada_id !== null || aula.active || usada > 0) {
        throw new ConflictException(
          'Esta aula já foi publicada ou acessada. Despublique em vez de excluir.',
        );
      }
      await manager.getRepository(AulaVersao).delete({ aula_id: aulaId });
      await manager.getRepository(Aula).delete({ id: aulaId });
      await recalcularXpModulo(manager, aula.modulo_id);
      await this.auditoria.registrar(manager, atorId, 'aula.excluida', aulaId, {
        titulo: aula.title,
      });
    });
  }

  async reordenar(atorId: number, moduloId: number, dto: OrdemAulasDto) {
    await this.dataSource.transaction(async (manager) => {
      const modulo = await manager.getRepository(Modulo).findOne({
        where: { id: moduloId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!modulo) throw new NotFoundException('Módulo não encontrado');
      const atuais = await manager
        .getRepository(Aula)
        .find({ where: { modulo_id: moduloId }, select: { id: true } });
      const mesmas =
        new Set(dto.aulaIds).size === dto.aulaIds.length &&
        dto.aulaIds.length === atuais.length &&
        atuais.every((a) => dto.aulaIds.includes(a.id));
      if (!mesmas) {
        throw new BadRequestException(
          'Envie todas as aulas do módulo, uma vez cada',
        );
      }
      await renumerarAulas(manager, dto.aulaIds);
      const primeira = dto.aulaIds[0];
      await this.auditoria.registrar(
        manager,
        atorId,
        'aula.reordenada',
        primeira,
        {
          modulo_id: moduloId,
          ordem: dto.aulaIds,
        },
      );
    });
  }

  /**
   * POST assinado para enviar uma imagem ou vídeo da aula. A chave é gerada aqui,
   * com sufixo aleatório; tipo e tamanho ficam travados na política do POST.
   */
  async presignMidia(aulaId: number, dto: MidiaDto) {
    const aceitos: readonly string[] =
      dto.tipo === 'video'
        ? CONTENT_UPLOAD_TYPES.video
        : CONTENT_UPLOAD_TYPES.page;
    if (!aceitos.includes(dto.contentType)) {
      throw new BadRequestException(
        dto.tipo === 'video'
          ? 'Envie um vídeo MP4'
          : 'Envie uma imagem PNG, JPG ou WebP',
      );
    }
    const aula = await this.dataSource.getRepository(Aula).findOne({
      where: { id: aulaId },
      select: { id: true, modulo_id: true },
    });
    if (!aula) throw new NotFoundException('Aula não encontrada');
    const chave = `modulos/${aula.modulo_id}/aulas/${aula.id}/midia/${randomBytes(12).toString('hex')}.${EXTENSAO[dto.contentType]}`;
    const limite =
      dto.tipo === 'video' ? MAX_UPLOAD_BYTES.video : MAX_UPLOAD_BYTES.page;
    const { url, fields } = await this.s3.generatePresignedUploadPost(
      chave,
      dto.contentType,
      limite,
    );
    return { uploadUrl: url, fields, chave, limiteBytes: limite };
  }
}
