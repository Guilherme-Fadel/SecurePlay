import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, IsNull, Not } from 'typeorm';
import { NOTIFICATION_EVENTS } from '../../notification/notification-events';
import { Aula, FormatoConteudo } from '../aula/aula.entity';
import { Modulo } from '../modulo/modulo.entity';
import { AulaVersao, StatusVersao } from '../aula-versao/aula-versao.entity';
import type { AulaDocumento } from '../aula-documento/aula-documento.contrato';
import { validarDocumento } from '../aula-documento/aula-documento.validador';
import { pendenciasPublicacao } from '../aula-documento/aula-documento.publicacao';
import { documentoParaAluno } from '../aula-documento/aula-documento.publico';
import { S3Service } from '../s3/s3.service';
import { PublicarDto, SalvarRascunhoDto } from './admin-aulas.dto';
import { AuditoriaAulas, aulaTravada, rascunhoDa } from './admin-aulas.suporte';
import { conferirArquivos, sincronizarQuiz } from './publicacao-apoio';
import { idsDeHabilidades } from '../bncc/bncc.regras';
import {
  conferirHabilidades,
  copiarMarcas,
  gravarMarcas,
  marcasDaVersao,
} from '../bncc/bncc-marcas';

const CONFLITO =
  'Esta aula foi alterada em outra aba ou por outra pessoa. Recarregue para ver a versão mais recente.';

/** Rascunho, publicação, histórico e prévia das aulas em blocos (ADR 0004). */
@Injectable()
export class AdminAulasPublicacaoService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly s3: S3Service,
    private readonly auditoria: AuditoriaAulas,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  private validar(aulaId: number, documento: unknown): AulaDocumento {
    const resultado = validarDocumento(documento, { aulaId });
    if (!resultado.ok) {
      throw new BadRequestException({
        message: 'O conteúdo da aula tem campos inválidos',
        erros: resultado.erros,
      });
    }
    return resultado.documento;
  }

  async salvarRascunho(atorId: number, aulaId: number, dto: SalvarRascunhoDto) {
    const documento = this.validar(aulaId, dto.documento);
    const bncc =
      dto.bncc === undefined ? undefined : idsDeHabilidades(dto.bncc);
    const salvo = await this.dataSource.transaction(async (manager) => {
      const aula = await aulaTravada(manager, aulaId);
      const repo = manager.getRepository(AulaVersao);
      const rascunho = await rascunhoDa(manager, aulaId, true);
      if (!rascunho) {
        if (dto.revisao !== 0) throw new ConflictException(CONFLITO);
        // O rascunho novo parte da versão no ar: herda as habilidades dela,
        // inclusive as já desativadas no catálogo.
        const doAr = aula.versao_publicada_id
          ? await marcasDaVersao(manager, aula.versao_publicada_id)
          : [];
        if (bncc) await conferirHabilidades(manager, bncc, doAr);
        const novo = await repo.save(
          repo.create({
            aula_id: aulaId,
            status: StatusVersao.RASCUNHO,
            conteudo: documento,
            revisao: 1,
            criado_por_id: atorId,
          }),
        );
        await gravarMarcas(manager, novo.id, bncc ?? doAr);
        return novo;
      }
      if (rascunho.revisao !== dto.revisao) {
        throw new ConflictException({
          message: CONFLITO,
          revisao: rascunho.revisao,
        });
      }
      if (bncc) {
        await conferirHabilidades(
          manager,
          bncc,
          await marcasDaVersao(manager, rascunho.id),
        );
        await gravarMarcas(manager, rascunho.id, bncc);
      }
      rascunho.conteudo = documento;
      rascunho.revisao += 1;
      return repo.save(rascunho);
    });
    return {
      revisao: salvo.revisao,
      updated_at: salvo.updated_at,
      pendencias: pendenciasPublicacao(documento),
    };
  }

  async descartarRascunho(aulaId: number): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await aulaTravada(manager, aulaId);
      await manager
        .getRepository(AulaVersao)
        .delete({ aula_id: aulaId, status: StatusVersao.RASCUNHO });
    });
  }

  async publicar(atorId: number, aulaId: number, dto: PublicarDto) {
    const rascunho = await rascunhoDa(this.dataSource.manager, aulaId);
    if (!rascunho) throw new NotFoundException('Não há rascunho para publicar');
    if (rascunho.revisao !== dto.revisao) throw new ConflictException(CONFLITO);
    // O que está no banco também passa pelo validador antes de ir para os alunos.
    const documento = this.validar(aulaId, rascunho.conteudo);
    const pendencias = [
      ...pendenciasPublicacao(documento),
      ...(await conferirArquivos(this.s3, documento)),
    ];
    if (pendencias.length) {
      throw new UnprocessableEntityException({
        message: 'Resolva as pendências antes de publicar',
        pendencias,
      });
    }

    const { numero, estavaAtiva, moduloId } = await this.dataSource.transaction(
      async (manager) => {
        const aula = await aulaTravada(manager, aulaId);
        const repo = manager.getRepository(AulaVersao);
        const atual = await rascunhoDa(manager, aulaId, true);
        if (!atual || atual.revisao !== dto.revisao)
          throw new ConflictException(CONFLITO);
        const ultima = await repo.findOne({
          where: { aula_id: aulaId, numero: Not(IsNull()) },
          order: { numero: 'DESC' },
        });
        const proximo = (ultima?.numero ?? 0) + 1;
        await repo.update(
          { aula_id: aulaId, status: StatusVersao.PUBLICADA },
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
        await sincronizarQuiz(manager, aulaId, documento.quiz);
        await manager.getRepository(Aula).update(
          { id: aulaId },
          {
            active: true,
            formato_conteudo: FormatoConteudo.BLOCOS,
            versao_publicada_id: atual.id,
          },
        );
        await this.auditoria.registrar(
          manager,
          atorId,
          'aula.publicada',
          aulaId,
          {
            numero: proximo,
          },
        );
        return {
          numero: proximo,
          estavaAtiva: aula.active,
          moduloId: aula.modulo_id,
        };
      },
    );
    if (!estavaAtiva) await this.anunciarModulo(moduloId);
    return { numero };
  }

  private async anunciarModulo(moduloId: number) {
    try {
      const modulo = await this.dataSource
        .getRepository(Modulo)
        .findOne({ where: { id: moduloId } });
      if (!modulo?.active) return;
      this.events?.emit(NOTIFICATION_EVENTS.moduloPublicado, {
        moduloId: modulo.id,
        titulo: modulo.title,
      });
    } catch {
      // best-effort: o aviso nunca desfaz a publicação
    }
  }

  async despublicar(atorId: number, aulaId: number): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await aulaTravada(manager, aulaId);
      await manager
        .getRepository(Aula)
        .update({ id: aulaId }, { active: false });
      await this.auditoria.registrar(
        manager,
        atorId,
        'aula.despublicada',
        aulaId,
      );
    });
  }

  async versoes(aulaId: number) {
    const versoes = await this.dataSource.getRepository(AulaVersao).find({
      where: { aula_id: aulaId, numero: Not(IsNull()) },
      order: { numero: 'DESC' },
      select: {
        id: true,
        numero: true,
        status: true,
        publicado_em: true,
        publicado_por_id: true,
      },
    });
    return versoes.map((v) => ({
      numero: v.numero,
      status: v.status,
      publicado_em: v.publicado_em,
      publicado_por_id: v.publicado_por_id,
    }));
  }

  /** Copia uma versão publicada para o rascunho (substitui o rascunho atual). */
  async restaurar(atorId: number, aulaId: number, numero: number) {
    const revisao = await this.dataSource.transaction(async (manager) => {
      await aulaTravada(manager, aulaId);
      const repo = manager.getRepository(AulaVersao);
      const origem = await repo.findOne({ where: { aula_id: aulaId, numero } });
      if (!origem) throw new NotFoundException('Versão não encontrada');
      const documento = this.validar(aulaId, origem.conteudo);
      const rascunho = await rascunhoDa(manager, aulaId, true);
      const salvo = rascunho
        ? await repo.save({
            ...rascunho,
            conteudo: documento,
            revisao: rascunho.revisao + 1,
          })
        : await repo.save(
            repo.create({
              aula_id: aulaId,
              status: StatusVersao.RASCUNHO,
              conteudo: documento,
              revisao: 1,
              criado_por_id: atorId,
            }),
          );
      // As habilidades da BNCC são da versão: voltam junto com o conteúdo.
      await copiarMarcas(manager, origem.id, salvo.id);
      await this.auditoria.registrar(
        manager,
        atorId,
        'aula.restaurada',
        aulaId,
        { numero },
      );
      return salvo.revisao;
    });
    return { revisao };
  }

  /** Prévia do rascunho (ou da versão no ar) como o aluno verá, mais o quiz completo. */
  async previa(aulaId: number) {
    const manager = this.dataSource.manager;
    const aula = await manager
      .getRepository(Aula)
      .findOne({ where: { id: aulaId } });
    if (!aula) throw new NotFoundException('Aula não encontrada');
    const versao =
      (await rascunhoDa(manager, aulaId)) ??
      (aula.versao_publicada_id
        ? await manager.getRepository(AulaVersao).findOne({
            where: { id: aula.versao_publicada_id, aula_id: aulaId },
          })
        : null);
    if (!versao)
      throw new NotFoundException('Esta aula ainda não tem conteúdo');
    const documento = this.validar(aulaId, versao.conteudo);
    return {
      documento: await documentoParaAluno(documento, (chave) =>
        this.s3.generatePresignedGetUrl(chave),
      ),
      quiz: documento.quiz,
    };
  }
}
