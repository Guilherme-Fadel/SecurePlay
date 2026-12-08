import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { DataSource, EntityManager, IsNull, Not } from 'typeorm';
import { Modulo } from '../modulo/modulo.entity';
import { StatusVersao } from '../aula-versao/aula-versao.entity';
import type { ErroDocumento } from '../aula-documento/aula-documento.coletor';
import { S3Service } from '../s3/s3.service';
import { AuditoriaAulas } from '../admin-aulas/admin-aulas.suporte';
import { conferirHabilidades, habilidadesPorIds } from '../bncc/bncc-marcas';
import { PlanoAulaVersao } from './plano-aula-versao.entity';
import {
  MATERIAL_TIPOS,
  type PlanoAulaDocumento,
  type TipoMaterial,
} from './plano-aula.contrato';
import { pendenciasPlano, validarPlano } from './plano-aula.validador';
import { PublicarPlanoDto, SalvarPlanoDto } from './plano-aula.dto';

const CONFLITO =
  'Este plano foi alterado em outra aba ou por outra pessoa. Recarregue para ver a versão mais recente.';

/**
 * Planos de aula por módulo (P6): rascunho e publicação no console da
 * plataforma. A leitura pela turma fica em `PlanoAulaTurmaService`.
 */
@Injectable()
export class PlanoAulaService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly s3: S3Service,
    private readonly auditoria: AuditoriaAulas,
  ) {}

  private validar(moduloId: number, documento: unknown): PlanoAulaDocumento {
    const resultado = validarPlano(documento, { moduloId });
    if (!resultado.ok)
      throw new BadRequestException({
        message: 'O plano de aula tem campos inválidos',
        erros: resultado.erros,
      });
    return resultado.documento;
  }

  private async moduloTravado(manager: EntityManager, moduloId: number) {
    const modulo = await manager.getRepository(Modulo).findOne({
      where: { id: moduloId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!modulo) throw new NotFoundException('Módulo não encontrado');
    return modulo;
  }

  private versao(
    manager: EntityManager,
    moduloId: number,
    status: StatusVersao.RASCUNHO | StatusVersao.PUBLICADA,
    travar = false,
  ) {
    return manager.getRepository(PlanoAulaVersao).findOne({
      where: { modulo_id: moduloId, status },
      order: { id: 'DESC' },
      ...(travar ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
  }

  /* ---------- Console da plataforma ---------- */

  async obter(moduloId: number) {
    const manager = this.dataSource.manager;
    const modulo = await manager
      .getRepository(Modulo)
      .findOne({ where: { id: moduloId }, select: { id: true, title: true } });
    if (!modulo) throw new NotFoundException('Módulo não encontrado');
    const [rascunho, publicada] = await Promise.all([
      this.versao(manager, moduloId, StatusVersao.RASCUNHO),
      this.versao(manager, moduloId, StatusVersao.PUBLICADA),
    ]);
    return {
      modulo: { id: modulo.id, titulo: modulo.title },
      rascunho: rascunho
        ? {
            revisao: rascunho.revisao,
            documento: rascunho.conteudo,
            updated_at: rascunho.updated_at,
            pendencias: pendenciasPlano(rascunho.conteudo),
            bncc: await habilidadesPorIds(manager, rascunho.conteudo.bncc),
          }
        : null,
      publicada: publicada
        ? {
            numero: publicada.numero,
            publicado_em: publicada.publicado_em,
            documento: publicada.conteudo,
            bncc: await habilidadesPorIds(manager, publicada.conteudo.bncc),
          }
        : null,
    };
  }

  async salvarRascunho(atorId: number, moduloId: number, dto: SalvarPlanoDto) {
    const documento = this.validar(moduloId, dto.documento);
    const salvo = await this.dataSource.transaction(async (manager) => {
      await this.moduloTravado(manager, moduloId);
      const repo = manager.getRepository(PlanoAulaVersao);
      const rascunho = await this.versao(
        manager,
        moduloId,
        StatusVersao.RASCUNHO,
        true,
      );
      if (!rascunho) {
        if (dto.revisao !== 0) throw new ConflictException(CONFLITO);
        // Começar do plano publicado mantém habilidades já desativadas.
        const publicada = await this.versao(
          manager,
          moduloId,
          StatusVersao.PUBLICADA,
        );
        await conferirHabilidades(
          manager,
          documento.bncc,
          publicada?.conteudo.bncc,
        );
        return repo.save(
          repo.create({
            modulo_id: moduloId,
            status: StatusVersao.RASCUNHO,
            conteudo: documento,
            revisao: 1,
            criado_por_id: atorId,
          }),
        );
      }
      if (rascunho.revisao !== dto.revisao)
        throw new ConflictException({
          message: CONFLITO,
          revisao: rascunho.revisao,
        });
      await conferirHabilidades(
        manager,
        documento.bncc,
        rascunho.conteudo.bncc,
      );
      rascunho.conteudo = documento;
      rascunho.revisao += 1;
      return repo.save(rascunho);
    });
    return {
      revisao: salvo.revisao,
      updated_at: salvo.updated_at,
      pendencias: pendenciasPlano(documento),
    };
  }

  async descartarRascunho(moduloId: number): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.moduloTravado(manager, moduloId);
      await manager
        .getRepository(PlanoAulaVersao)
        .delete({ modulo_id: moduloId, status: StatusVersao.RASCUNHO });
    });
  }

  /** Confere no S3 que cada material existe, com tipo e tamanho permitidos. */
  private async conferirMateriais(
    doc: PlanoAulaDocumento,
  ): Promise<ErroDocumento[]> {
    const erros: ErroDocumento[] = [];
    for (const [i, material] of doc.materiais.entries()) {
      if (!material.arquivo) continue;
      const caminho = `materiais[${i}].arquivo`;
      const head = await this.s3.headObject(material.arquivo);
      // O tipo gravado no S3 precisa bater com a extensão da chave.
      const regra = head
        ? MATERIAL_TIPOS[head.contentType as TipoMaterial]
        : undefined;
      const extensao = material.arquivo.slice(
        material.arquivo.lastIndexOf('.') + 1,
      );
      if (!head)
        erros.push({
          caminho,
          mensagem: 'Arquivo não encontrado. Envie de novo.',
        });
      else if (!regra || regra.extensao !== extensao)
        erros.push({ caminho, mensagem: 'Tipo de arquivo não permitido' });
      else if (head.contentLength > regra.maxBytes)
        erros.push({ caminho, mensagem: 'Arquivo maior que o permitido' });
    }
    return erros;
  }

  async publicar(atorId: number, moduloId: number, dto: PublicarPlanoDto) {
    const rascunho = await this.versao(
      this.dataSource.manager,
      moduloId,
      StatusVersao.RASCUNHO,
    );
    if (!rascunho) throw new NotFoundException('Não há rascunho para publicar');
    if (rascunho.revisao !== dto.revisao) throw new ConflictException(CONFLITO);
    // O que está no banco também passa pelo validador antes de ir para as escolas.
    const documento = this.validar(moduloId, rascunho.conteudo);
    const pendencias = [
      ...pendenciasPlano(documento),
      ...(await this.conferirMateriais(documento)),
    ];
    if (pendencias.length)
      throw new UnprocessableEntityException({
        message: 'Resolva as pendências antes de publicar',
        pendencias,
      });
    const numero = await this.dataSource.transaction(async (manager) => {
      await this.moduloTravado(manager, moduloId);
      const repo = manager.getRepository(PlanoAulaVersao);
      const atual = await this.versao(
        manager,
        moduloId,
        StatusVersao.RASCUNHO,
        true,
      );
      if (!atual || atual.revisao !== dto.revisao)
        throw new ConflictException(CONFLITO);
      const ultima = await repo.findOne({
        where: { modulo_id: moduloId, numero: Not(IsNull()) },
        order: { numero: 'DESC' },
      });
      const proximo = (ultima?.numero ?? 0) + 1;
      await repo.update(
        { modulo_id: moduloId, status: StatusVersao.PUBLICADA },
        { status: StatusVersao.ARQUIVADA },
      );
      await repo.update(
        { id: atual.id },
        {
          status: StatusVersao.PUBLICADA,
          numero: proximo,
          conteudo: documento,
          publicado_por_id: atorId,
          publicado_em: new Date(),
        },
      );
      await this.auditoria.registrar(
        manager,
        atorId,
        'plano_aula.publicado',
        moduloId,
        { numero: proximo },
        'plano_aula',
      );
      return proximo;
    });
    return { numero };
  }

  /**
   * POST assinado para enviar um material (PDF ou imagem). A chave é gerada
   * aqui, com sufixo aleatório; tipo e tamanho ficam travados na política.
   */
  async presignMaterial(moduloId: number, contentType: string) {
    const regra = MATERIAL_TIPOS[contentType as TipoMaterial];
    if (!regra)
      throw new BadRequestException(
        'Envie um PDF ou uma imagem PNG, JPG ou WebP',
      );
    const existe = await this.dataSource
      .getRepository(Modulo)
      .exists({ where: { id: moduloId } });
    if (!existe) throw new NotFoundException('Módulo não encontrado');
    const chave = `modulos/${moduloId}/plano/${randomBytes(12).toString('hex')}.${regra.extensao}`;
    const { url, fields } = await this.s3.generatePresignedUploadPost(
      chave,
      contentType,
      regra.maxBytes,
    );
    return { uploadUrl: url, fields, chave, limiteBytes: regra.maxBytes };
  }
}
