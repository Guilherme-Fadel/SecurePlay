import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { Modulo } from '../modulo/modulo.entity';
import { StatusVersao } from '../aula-versao/aula-versao.entity';
import { S3Service } from '../s3/s3.service';
import { conferirHabilidades, habilidadesPorIds } from '../bncc/bncc-marcas';
import { AdminAuditService } from '../../admin/admin-audit.service';
import { pode } from '../../auth/permissoes';
import {
  TurmaAcessoService,
  type Ator,
} from '../../turma/turma-acesso.service';
import { Turma } from '../../turma/entities/turma.entity';
import { TurmaModulo } from '../../turma/entities/turma-modulo.entity';
import { PlanoAulaVersao } from './plano-aula-versao.entity';
import { PlanoAulaTurma } from './plano-aula-turma.entity';
import { planoVazio, type PlanoAulaDocumento } from './plano-aula.contrato';
import { tipoDoMaterial, validarPlano } from './plano-aula.validador';
import type { SalvarPlanoDto } from './plano-aula.dto';
import {
  dataIso,
  errosDeMateriais,
  pendenciasPlanoTurma,
} from './plano-aula-turma.regras';

const SEM_PLANO = 'Este módulo ainda não tem plano de aula';
const CONFLITO =
  'O plano foi alterado em outra janela. Recarregue para ver a versão mais recente.';

export type OrigemPlano = 'turma' | 'secureplay';

/**
 * Plano de aula na turma (P6). A turma vê o plano adaptado dela, se houver, ou o
 * publicado pela SecurePlay. Professor vinculado, coordenação, direção e
 * plataforma adaptam (`turma.editar_pedagogico`); suporte só lê. O escopo da
 * turma é conferido antes de qualquer leitura; alunos nem chegam aqui.
 */
@Injectable()
export class PlanoAulaTurmaService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly s3: S3Service,
    private readonly acesso: TurmaAcessoService,
    private readonly audit: AdminAuditService,
  ) {}

  private publicada(manager: EntityManager, moduloId: number) {
    return manager.getRepository(PlanoAulaVersao).findOne({
      where: { modulo_id: moduloId, status: StatusVersao.PUBLICADA },
      order: { id: 'DESC' },
    });
  }

  private daTurma(
    manager: EntityManager,
    turmaId: number,
    moduloId: number,
    travar = false,
  ) {
    return manager.getRepository(PlanoAulaTurma).findOne({
      where: { turma_id: turmaId, modulo_id: moduloId },
      ...(travar ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
  }

  /** Documento gravado passa de novo pelo validador antes de sair. */
  private revalidar(moduloId: number, documento: unknown): PlanoAulaDocumento {
    const resultado = validarPlano(documento, { moduloId });
    if (!resultado.ok)
      throw new InternalServerErrorException('Plano de aula inválido');
    return resultado.documento;
  }

  /** Módulo ativo e na jornada da turma; senão 404. */
  private async moduloDaJornada(
    manager: EntityManager,
    turmaId: number,
    moduloId: number,
  ) {
    const naJornada = await manager
      .getRepository(TurmaModulo)
      .exists({ where: { turma_id: turmaId, modulo_id: moduloId } });
    const modulo = naJornada
      ? await manager
          .getRepository(Modulo)
          .findOne({ where: { id: moduloId, active: true } })
      : null;
    if (!modulo)
      throw new NotFoundException('Módulo não encontrado nesta turma');
    return modulo;
  }

  private podeEditar(ator: Ator, turma: Turma) {
    return pode(ator, 'turma.editar_pedagogico') && turma.ativa;
  }

  /** Módulos da jornada com plano (da turma ou da SecurePlay) e se quem lê pode adaptar. */
  async planosDaTurma(atorId: number, turmaId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    const turma = await this.acesso.assertPodeVerTurma(ator, turmaId);
    const linhas = await this.dataSource.query<Record<string, unknown>[]>(
      `SELECT tm.modulo_id,
              p.numero,
              p.publicado_em,
              pt.updated_at AS adaptado_em
         FROM turma_modulo tm
         JOIN modulo m ON m.id = tm.modulo_id AND m.active = 1
         LEFT JOIN plano_aula_versao p ON p.modulo_id = m.id AND p.status = 'publicada'
         LEFT JOIN plano_aula_turma pt ON pt.modulo_id = m.id AND pt.turma_id = tm.turma_id
        WHERE tm.turma_id = ?
        ORDER BY tm.posicao`,
      [turma.id],
    );
    return {
      pode_editar: this.podeEditar(ator, turma),
      modulos: linhas.map((l) => ({
        modulo_id: Number(l.modulo_id),
        numero: l.numero === null ? null : Number(l.numero),
        publicado_em: dataIso(l.publicado_em),
        adaptado_em: dataIso(l.adaptado_em),
      })),
    };
  }

  /** Plano que a turma usa: o adaptado, senão o da SecurePlay; materiais em links temporários. */
  async planoDaTurma(atorId: number, turmaId: number, moduloId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    const turma = await this.acesso.assertPodeVerTurma(ator, turmaId);
    const manager = this.dataSource.manager;
    const modulo = await this.moduloDaJornada(manager, turma.id, moduloId);
    const [adaptado, publicada] = await Promise.all([
      this.daTurma(manager, turma.id, moduloId),
      this.publicada(manager, moduloId),
    ]);
    if (!adaptado && !publicada) throw new NotFoundException(SEM_PLANO);
    const doc = this.revalidar(
      moduloId,
      adaptado ? adaptado.conteudo : publicada!.conteudo,
    );
    return {
      turma: { id: turma.id, nome: turma.nome },
      modulo: { id: modulo.id, titulo: modulo.title },
      origem: adaptado ? 'turma' : 'secureplay',
      numero: adaptado ? null : publicada!.numero,
      publicado_em: adaptado ? null : publicada!.publicado_em,
      adaptado_em: adaptado?.updated_at ?? null,
      tem_plano_secureplay: Boolean(publicada),
      pode_editar: this.podeEditar(ator, turma),
      duracao_minutos: doc.roteiro.reduce((soma, p) => soma + p.minutos, 0),
      objetivo: doc.objetivo,
      roteiro: doc.roteiro,
      atividade_offline: doc.atividade_offline,
      perguntas: doc.perguntas,
      materiais: await Promise.all(
        doc.materiais
          .filter((m) => m.arquivo)
          .map(async (m) => ({
            id: m.id,
            nome: m.nome,
            tipo: tipoDoMaterial(m.arquivo!),
            url: await this.s3
              .generatePresignedGetUrl(m.arquivo!)
              .catch(() => null),
          })),
      ),
      bncc: (await habilidadesPorIds(manager, doc.bncc)).map((h) => ({
        id: h.id,
        codigo: h.codigo,
        descricao: h.descricao,
        eixo: h.eixo,
      })),
    };
  }

  /** Ponto de partida do editor: o adaptado, senão uma cópia do plano da SecurePlay, senão vazio. */
  async edicao(atorId: number, turmaId: number, moduloId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    const turma = await this.acesso.assertPodeEditarJornada(ator, turmaId);
    if (!turma.ativa) throw new ConflictException('Turma arquivada');
    const manager = this.dataSource.manager;
    const modulo = await this.moduloDaJornada(manager, turma.id, moduloId);
    const [adaptado, publicada] = await Promise.all([
      this.daTurma(manager, turma.id, moduloId),
      this.publicada(manager, moduloId),
    ]);
    const documento = adaptado
      ? this.revalidar(moduloId, adaptado.conteudo)
      : publicada
        ? this.revalidar(moduloId, publicada.conteudo)
        : planoVazio();
    const materiais = await Promise.all(
      documento.materiais
        .filter((m) => m.arquivo)
        .map(async (m) => ({
          id: m.id,
          nome: m.nome,
          tipo: tipoDoMaterial(m.arquivo!),
          url: await this.s3
            .generatePresignedGetUrl(m.arquivo!)
            .catch(() => null),
        })),
    );
    return {
      turma: { id: turma.id, nome: turma.nome },
      modulo: { id: modulo.id, titulo: modulo.title },
      origem: adaptado ? 'turma' : publicada ? 'secureplay' : null,
      revisao: adaptado?.revisao ?? 0,
      documento,
      materiais,
      bncc: await habilidadesPorIds(manager, documento.bncc),
      tem_plano_secureplay: Boolean(publicada),
    };
  }

  /**
   * Salva o plano da turma. Materiais só podem ser os que já existem no plano da
   * SecurePlay ou no próprio plano da turma (a turma não envia arquivos).
   */
  async salvar(
    atorId: number,
    turmaId: number,
    moduloId: number,
    dto: SalvarPlanoDto,
  ) {
    const resultado = validarPlano(dto.documento, { moduloId });
    if (!resultado.ok)
      throw new BadRequestException({
        message: 'O plano de aula tem campos inválidos',
        erros: resultado.erros,
      });
    const documento = resultado.documento;
    const pendencias = pendenciasPlanoTurma(documento);
    if (pendencias.length)
      throw new BadRequestException({
        message: 'Complete o plano antes de salvar',
        erros: pendencias,
      });

    const ator = await this.acesso.carregarAtor(atorId);
    const salvo = await this.dataSource.transaction(async (manager) => {
      const turma = await this.acesso.assertPodeEditarJornada(ator, turmaId, {
        manager,
        lock: true,
      });
      if (!turma.ativa) throw new ConflictException('Turma arquivada');
      await this.moduloDaJornada(manager, turma.id, moduloId);
      const repo = manager.getRepository(PlanoAulaTurma);
      const atual = await this.daTurma(manager, turma.id, moduloId, true);
      const publicada = await this.publicada(manager, moduloId);
      const atualRevisao = atual?.revisao ?? 0;
      if (dto.revisao !== atualRevisao)
        throw new ConflictException({
          message: CONFLITO,
          revisao: atualRevisao,
        });

      const erros = errosDeMateriais(documento, [
        publicada?.conteudo,
        atual?.conteudo,
      ]);
      if (erros.length)
        throw new BadRequestException({
          message: 'Revise os materiais do plano',
          erros,
        });
      await conferirHabilidades(manager, documento.bncc, [
        ...(publicada?.conteudo.bncc ?? []),
        ...(atual?.conteudo.bncc ?? []),
      ]);

      const registro = atual
        ? Object.assign(atual, {
            conteudo: documento,
            revisao: atual.revisao + 1,
            atualizado_por_id: atorId,
          })
        : repo.create({
            turma_id: turma.id,
            modulo_id: moduloId,
            conteudo: documento,
            revisao: 1,
            criado_por_id: atorId,
            atualizado_por_id: atorId,
          });
      const gravado = await repo.save(registro);
      await this.audit.registrar(
        {
          empresaId: turma.empresa_id,
          atorId,
          acao: atual ? 'turma.plano_aula.atualizar' : 'turma.plano_aula.criar',
          alvoTipo: 'turma',
          alvoId: turma.id,
          detalhes: { modulo_id: moduloId, revisao: gravado.revisao },
        },
        manager,
      );
      return gravado;
    });
    return { revisao: salvo.revisao, updated_at: salvo.updated_at };
  }

  /** Apaga a adaptação: a turma volta a ver o plano da SecurePlay (ou nenhum). */
  async restaurar(atorId: number, turmaId: number, moduloId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    await this.dataSource.transaction(async (manager) => {
      const turma = await this.acesso.assertPodeEditarJornada(ator, turmaId, {
        manager,
        lock: true,
      });
      if (!turma.ativa) throw new ConflictException('Turma arquivada');
      const atual = await this.daTurma(manager, turma.id, moduloId, true);
      if (!atual)
        throw new NotFoundException(
          'Esta turma não tem plano próprio neste módulo',
        );
      await manager.getRepository(PlanoAulaTurma).delete({ id: atual.id });
      await this.audit.registrar(
        {
          empresaId: turma.empresa_id,
          atorId,
          acao: 'turma.plano_aula.restaurar',
          alvoTipo: 'turma',
          alvoId: turma.id,
          detalhes: { modulo_id: moduloId },
        },
        manager,
      );
    });
  }
}
