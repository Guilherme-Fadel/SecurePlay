import {
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { Modulo } from '../modulo/modulo.entity';
import { StatusVersao } from '../aula-versao/aula-versao.entity';
import { S3Service } from '../s3/s3.service';
import { habilidadesPorIds } from '../bncc/bncc-marcas';
import { TurmaAcessoService } from '../../turma/turma-acesso.service';
import { TurmaModulo } from '../../turma/entities/turma-modulo.entity';
import { PlanoAulaVersao } from './plano-aula-versao.entity';
import type { PlanoAulaDocumento } from './plano-aula.contrato';
import { tipoDoMaterial, validarPlano } from './plano-aula.validador';

const SEM_PLANO = 'Este módulo ainda não tem plano de aula publicado';

/**
 * Plano de aula publicado na turma (P6): professor vinculado, coordenação,
 * direção, plataforma e suporte. O escopo da turma é conferido antes de
 * qualquer leitura; alunos nem chegam aqui (o controlador exige papel de gestão).
 */
@Injectable()
export class PlanoAulaTurmaService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly s3: S3Service,
    private readonly acesso: TurmaAcessoService,
  ) {}

  private publicada(manager: EntityManager, moduloId: number) {
    return manager.getRepository(PlanoAulaVersao).findOne({
      where: { modulo_id: moduloId, status: StatusVersao.PUBLICADA },
      order: { id: 'DESC' },
    });
  }

  /** O publicado passa de novo pelo validador antes de ir para a turma. */
  private validar(moduloId: number, documento: unknown): PlanoAulaDocumento {
    const resultado = validarPlano(documento, { moduloId });
    if (!resultado.ok)
      throw new InternalServerErrorException('Plano de aula inválido');
    return resultado.documento;
  }

  /** Módulos da jornada da turma que têm plano publicado. */
  async planosDaTurma(atorId: number, turmaId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    const turma = await this.acesso.assertPodeVerTurma(ator, turmaId);
    const linhas = await this.dataSource.query<Record<string, unknown>[]>(
      `SELECT p.modulo_id, p.numero, p.publicado_em
         FROM turma_modulo tm
         JOIN modulo m ON m.id = tm.modulo_id AND m.active = 1
         JOIN plano_aula_versao p ON p.modulo_id = m.id AND p.status = 'publicada'
        WHERE tm.turma_id = ?
        ORDER BY tm.posicao`,
      [turma.id],
    );
    return linhas.map((l) => ({
      modulo_id: Number(l.modulo_id),
      numero: Number(l.numero),
      publicado_em:
        l.publicado_em instanceof Date
          ? l.publicado_em.toISOString()
          : String(l.publicado_em),
    }));
  }

  /** Plano publicado de um módulo da jornada, com os materiais em links temporários. */
  async planoDaTurma(atorId: number, turmaId: number, moduloId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    const turma = await this.acesso.assertPodeVerTurma(ator, turmaId);
    const manager = this.dataSource.manager;
    const naJornada = await manager
      .getRepository(TurmaModulo)
      .exists({ where: { turma_id: turma.id, modulo_id: moduloId } });
    const modulo = naJornada
      ? await manager
          .getRepository(Modulo)
          .findOne({ where: { id: moduloId, active: true } })
      : null;
    if (!modulo)
      throw new NotFoundException('Módulo não encontrado nesta turma');
    const publicada = await this.publicada(manager, moduloId);
    if (!publicada) throw new NotFoundException(SEM_PLANO);
    const doc = this.validar(moduloId, publicada.conteudo);
    return {
      turma: { id: turma.id, nome: turma.nome },
      modulo: { id: modulo.id, titulo: modulo.title },
      numero: publicada.numero,
      publicado_em: publicada.publicado_em,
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
}
