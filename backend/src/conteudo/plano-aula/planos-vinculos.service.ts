import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { S3Service } from '../s3/s3.service';
import { AdminAuditService } from '../../admin/admin-audit.service';
import { pode, veTodaAEscola } from '../../auth/permissoes';
import {
  TurmaAcessoService,
  type Ator,
} from '../../turma/turma-acesso.service';
import { Turma } from '../../turma/entities/turma.entity';
import { validarPlano } from './plano-aula.validador';
import type { VincularTurmasDto } from './plano-aula.dto';
import { Plano, PlanoTurma } from './plano.entity';
import { cabecalhoDoPlano, leituraDoPlano } from './planos.leitura';
import {
  alvoDoPlano,
  assertAutor,
  atorDaEscola,
  dataIso,
  ehAutor,
  PLANO_NAO_ENCONTRADO,
  podeLer,
  type AtorDaEscola,
} from './planos.regras';

type LinhaTurma = {
  id: number;
  nome: string;
  ano_letivo: number;
  elegivel: unknown;
  plano_id: number | null;
  plano_titulo: string | null;
};

/**
 * Vínculo dos planos com as turmas (P6). Na biblioteca, quem escreveu escolhe as
 * turmas dele (só as que pode editar e que têm o módulo na jornada); uma turma
 * usa um plano por módulo e um por aula. Na turma, todo mundo que vê a turma lê
 * os planos vinculados; quem edita o pedagógico pode desvincular.
 */
@Injectable()
export class PlanosVinculosService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly s3: S3Service,
    private readonly acesso: TurmaAcessoService,
    private readonly audit: AdminAuditService,
  ) {}

  /** Turmas ativas que o ator pode editar, com o estado do vínculo deste plano. */
  private async turmasEditaveis(
    manager: EntityManager,
    ator: AtorDaEscola,
    plano: Plano,
  ) {
    const alvo = alvoDoPlano(plano);
    const doProfessor = !veTodaAEscola(ator.role);
    const linhas = await manager.query<LinhaTurma[]>(
      `SELECT t.id, t.nome, t.ano_letivo,
              EXISTS (SELECT 1 FROM turma_modulo tm
                       WHERE tm.turma_id = t.id AND tm.modulo_id = ?) AS elegivel,
              pt.plano_id, p.titulo AS plano_titulo
         FROM turma t
         LEFT JOIN plano_turma pt
                ON pt.turma_id = t.id AND pt.tipo = ? AND pt.alvo_id = ?
         LEFT JOIN plano p ON p.id = pt.plano_id
        WHERE t.empresa_id = ? AND t.ativa = 1
          ${doProfessor ? 'AND EXISTS (SELECT 1 FROM turma_professor tp WHERE tp.turma_id = t.id AND tp.usuario_id = ?)' : ''}
        ORDER BY t.ano_letivo DESC, t.nome`,
      [
        plano.modulo_id,
        alvo.tipo,
        alvo.alvo_id,
        ator.empresa_id,
        ...(doProfessor ? [ator.id] : []),
      ],
    );
    return linhas.map((l) => ({
      id: Number(l.id),
      nome: l.nome,
      ano_letivo: Number(l.ano_letivo),
      elegivel: Boolean(Number(l.elegivel)),
      vinculada: l.plano_id !== null && Number(l.plano_id) === plano.id,
      outro_plano:
        l.plano_id !== null && Number(l.plano_id) !== plano.id
          ? { id: Number(l.plano_id), titulo: l.plano_titulo ?? '' }
          : null,
    }));
  }

  private async planoLegivel(
    manager: EntityManager,
    ator: AtorDaEscola,
    id: number,
    travar = false,
  ) {
    const plano = await manager.getRepository(Plano).findOne({
      where: { id },
      ...(travar ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!plano || !podeLer(ator, plano))
      throw new NotFoundException(PLANO_NAO_ENCONTRADO);
    return plano;
  }

  async turmasDoPlano(atorId: number, planoId: number) {
    const ator = atorDaEscola(await this.acesso.carregarAtor(atorId));
    const manager = this.dataSource.manager;
    const plano = await this.planoLegivel(manager, ator, planoId);
    return {
      pode_vincular: ehAutor(ator, plano),
      turmas: ehAutor(ator, plano)
        ? await this.turmasEditaveis(manager, ator, plano)
        : [],
    };
  }

  /**
   * Deixa o plano vinculado exatamente às turmas pedidas, entre as que quem
   * escreveu pode editar. Turma que já usa outro plano no mesmo módulo/aula só
   * troca com `substituir`; sem ele, 409 com a lista.
   */
  async vincular(atorId: number, planoId: number, dto: VincularTurmasDto) {
    const ator = atorDaEscola(await this.acesso.carregarAtor(atorId));
    const pedidas = new Set(dto.turmaIds);
    return this.dataSource.transaction(async (manager) => {
      const plano = await this.planoLegivel(manager, ator, planoId, true);
      assertAutor(ator, plano);
      const alvo = alvoDoPlano(plano);
      const turmas = await this.turmasEditaveis(manager, ator, plano);
      const porId = new Map(turmas.map((t) => [t.id, t]));
      const fora = [...pedidas].filter((id) => !porId.has(id));
      if (fora.length) throw new NotFoundException('Turma não encontrada');
      const semModulo = [...pedidas]
        .map((id) => porId.get(id)!)
        .filter((t) => !t.elegivel);
      if (semModulo.length)
        throw new BadRequestException({
          message: 'O módulo do plano não está na jornada destas turmas',
          turmas: semModulo.map((t) => ({ id: t.id, nome: t.nome })),
        });
      const conflitos = turmas.filter(
        (t) => pedidas.has(t.id) && t.outro_plano,
      );
      if (conflitos.length && !dto.substituir)
        throw new ConflictException({
          message: 'Algumas turmas já usam outro plano aqui',
          conflitos: conflitos.map((t) => ({
            turma_id: t.id,
            turma_nome: t.nome,
            plano_titulo: t.outro_plano!.titulo,
          })),
        });

      const repo = manager.getRepository(PlanoTurma);
      const novas = turmas.filter((t) => pedidas.has(t.id) && !t.vinculada);
      const removidas = turmas.filter((t) => t.vinculada && !pedidas.has(t.id));
      if (conflitos.length)
        await repo.delete({
          turma_id: In(conflitos.map((t) => t.id)),
          tipo: alvo.tipo,
          alvo_id: alvo.alvo_id,
        });
      if (removidas.length)
        await repo.delete({
          plano_id: plano.id,
          turma_id: In(removidas.map((t) => t.id)),
        });
      if (novas.length)
        await repo.insert(
          novas.map((t) => ({
            plano_id: plano.id,
            turma_id: t.id,
            tipo: alvo.tipo,
            alvo_id: alvo.alvo_id,
            vinculado_por_id: ator.id,
          })),
        );
      if (novas.length || removidas.length)
        await this.audit.registrar(
          {
            empresaId: ator.empresa_id,
            atorId: ator.id,
            acao: 'plano.vincular',
            alvoTipo: 'plano',
            alvoId: plano.id,
            detalhes: {
              adicionadas: novas.map((t) => t.id),
              removidas: removidas.map((t) => t.id),
              substituidas: conflitos.map((t) => t.id),
            },
          },
          manager,
        );
      return {
        vinculadas: turmas.filter((t) => pedidas.has(t.id)).length,
      };
    });
  }

  private podeCriar(ator: Ator, turma: Turma) {
    return (
      turma.ativa &&
      pode(ator, 'escola.planos') &&
      ator.empresa_id === turma.empresa_id
    );
  }

  /** Planos vinculados à turma, por módulo e por aula, para a jornada. */
  async planosDaTurma(atorId: number, turmaId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    const turma = await this.acesso.assertPodeVerTurma(ator, turmaId);
    const linhas = await this.dataSource.query<Record<string, unknown>[]>(
      `SELECT pt.tipo, pt.alvo_id, p.id, p.titulo, p.autor_id,
              u.name AS autor_nome, p.updated_at
         FROM plano_turma pt
         JOIN plano p ON p.id = pt.plano_id
         LEFT JOIN usuario u ON u.id = p.autor_id
        WHERE pt.turma_id = ?`,
      [turma.id],
    );
    return {
      pode_desvincular: pode(ator, 'turma.editar_pedagogico') && turma.ativa,
      pode_criar: this.podeCriar(ator, turma),
      planos: linhas.map((l) => ({
        tipo: l.tipo as 'modulo' | 'aula',
        alvo_id: Number(l.alvo_id),
        plano_id: Number(l.id),
        titulo: String(l.titulo),
        autor:
          l.autor_id === null ? null : ((l.autor_nome as string | null) ?? ''),
        meu: l.autor_id !== null && Number(l.autor_id) === ator.id,
        updated_at: dataIso(l.updated_at),
      })),
    };
  }

  /** Um plano vinculado, como a turma lê e imprime. Não vinculado = 404. */
  async planoNaTurma(atorId: number, turmaId: number, planoId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    const turma = await this.acesso.assertPodeVerTurma(ator, turmaId);
    const manager = this.dataSource.manager;
    const vinculo = await manager
      .getRepository(PlanoTurma)
      .findOne({ where: { turma_id: turma.id, plano_id: planoId } });
    const plano = vinculo
      ? await manager.getRepository(Plano).findOne({ where: { id: planoId } })
      : null;
    if (!plano) throw new NotFoundException(PLANO_NAO_ENCONTRADO);
    const r = validarPlano(plano.conteudo, { empresaId: plano.empresa_id });
    if (!r.ok) throw new NotFoundException(PLANO_NAO_ENCONTRADO);
    const cabecalho = await cabecalhoDoPlano(manager, plano);
    return {
      id: plano.id,
      titulo: plano.titulo,
      tipo: plano.tipo,
      turma: { id: turma.id, nome: turma.nome },
      modulo: cabecalho.modulo,
      aula: cabecalho.aula,
      autor: cabecalho.autor?.nome ?? null,
      meu: ehAutor(ator, plano),
      updated_at: plano.updated_at,
      ...(await leituraDoPlano(manager, this.s3, r.documento)),
    };
  }

  /** Tira o plano da turma (o plano continua na biblioteca de quem escreveu). */
  async desvincular(atorId: number, turmaId: number, planoId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    await this.dataSource.transaction(async (manager) => {
      const turma = await this.acesso.assertPodeEditarJornada(ator, turmaId, {
        manager,
        lock: true,
      });
      if (!turma.ativa) throw new ConflictException('Turma arquivada');
      const repo = manager.getRepository(PlanoTurma);
      const vinculo = await repo.findOne({
        where: { turma_id: turma.id, plano_id: planoId },
      });
      if (!vinculo) throw new NotFoundException(PLANO_NAO_ENCONTRADO);
      await repo.delete({ id: vinculo.id });
      await this.audit.registrar(
        {
          empresaId: turma.empresa_id,
          atorId: ator.id,
          acao: 'turma.plano.desvincular',
          alvoTipo: 'turma',
          alvoId: turma.id,
          detalhes: {
            plano_id: planoId,
            tipo: vinculo.tipo,
            alvo_id: vinculo.alvo_id,
          },
        },
        manager,
      );
    });
  }
}
