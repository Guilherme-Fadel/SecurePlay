import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { Aula } from '../aula/aula.entity';
import { Modulo } from '../modulo/modulo.entity';
import { S3Service } from '../s3/s3.service';
import { conferirHabilidades, habilidadesPorIds } from '../bncc/bncc-marcas';
import { BnccService } from '../bncc/bncc.service';
import type { ListarHabilidadesDto } from '../bncc/bncc.dto';
import { AdminAuditService } from '../../admin/admin-audit.service';
import { TurmaAcessoService } from '../../turma/turma-acesso.service';
import {
  MATERIAL_TIPOS,
  type PlanoAulaDocumento,
  type TipoMaterial,
} from './plano-aula.contrato';
import { validarPlano } from './plano-aula.validador';
import type {
  CriarPlanoDto,
  ListarPlanosDto,
  SalvarPlanoDto,
} from './plano-aula.dto';
import { Plano } from './plano.entity';
import {
  assertAutor,
  atorDaEscola,
  CONFLITO_PLANO,
  ehAutor,
  PLANO_NAO_ENCONTRADO,
  pendenciasDoPlano,
  podeExcluir,
  podeLer,
  tituloDaCopia,
  type AtorDaEscola,
} from './planos.regras';
import {
  conferirMateriais,
  leituraDoPlano,
  cabecalhoDoPlano,
} from './planos.leitura';
import { catalogoDeAlvos, listarPlanos } from './planos.consultas';

/**
 * Biblioteca de planos (P6). O professor escreve o plano de um módulo ou de uma
 * aula e depois vincula nas turmas (`PlanosVinculosService`). Só quem escreveu
 * altera; direção e coordenação leem os da escola e podem duplicar.
 */
@Injectable()
export class PlanosService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly s3: S3Service,
    private readonly acesso: TurmaAcessoService,
    private readonly audit: AdminAuditService,
    private readonly bncc: BnccService,
  ) {}

  private async ator(atorId: number) {
    return atorDaEscola(await this.acesso.carregarAtor(atorId));
  }

  /** Documento gravado passa de novo pelo validador antes de sair. */
  revalidar(plano: Plano): PlanoAulaDocumento {
    const r = validarPlano(plano.conteudo, { empresaId: plano.empresa_id });
    if (!r.ok) throw new InternalServerErrorException('Plano inválido');
    return r.documento;
  }

  private async legivel(
    ator: AtorDaEscola,
    id: number,
    manager?: EntityManager,
  ) {
    const plano = await (manager ?? this.dataSource.manager)
      .getRepository(Plano)
      .findOne({ where: { id } });
    if (!plano || !podeLer(ator, plano))
      throw new NotFoundException(PLANO_NAO_ENCONTRADO);
    return plano;
  }

  /** Texto, pendências, materiais e BNCC; lança 400 com a lista de erros. */
  private async validar(
    titulo: string,
    documento: unknown,
    empresaId: number,
    anterior?: PlanoAulaDocumento | null,
  ) {
    const r = validarPlano(documento, { empresaId });
    if (!r.ok)
      throw new BadRequestException({
        message: 'O plano tem campos inválidos',
        erros: r.erros,
      });
    const erros = [
      ...pendenciasDoPlano(titulo, r.documento),
      ...(await conferirMateriais(this.s3, r.documento, anterior)),
    ];
    if (erros.length)
      throw new BadRequestException({
        message: 'Complete o plano antes de salvar',
        erros,
      });
    return r.documento;
  }

  /** Módulo ativo e, no plano de aula, uma aula ativa desse módulo. */
  private async alvo(
    manager: EntityManager,
    dto: Pick<CriarPlanoDto, 'tipo' | 'modulo_id' | 'aula_id'>,
  ) {
    const modulo = await manager
      .getRepository(Modulo)
      .findOne({ where: { id: dto.modulo_id, active: true } });
    if (!modulo) throw new NotFoundException('Módulo não encontrado');
    if (dto.tipo === 'modulo') return { modulo, aula: null };
    const aula = dto.aula_id
      ? await manager.getRepository(Aula).findOne({
          where: { id: dto.aula_id, modulo_id: modulo.id, active: true },
        })
      : null;
    if (!aula)
      throw new BadRequestException({
        message: 'Escolha a aula do plano',
        erros: [{ caminho: 'aula_id', mensagem: 'Escolha uma aula do módulo' }],
      });
    return { modulo, aula };
  }

  async listar(atorId: number, f: ListarPlanosDto) {
    return listarPlanos(this.dataSource, await this.ator(atorId), f);
  }

  /** Módulos e aulas ativos, para escolher o alvo do plano. */
  async catalogo(atorId: number) {
    await this.ator(atorId);
    return catalogoDeAlvos(this.dataSource);
  }

  async catalogoBncc(atorId: number, filtros: ListarHabilidadesDto) {
    await this.ator(atorId);
    return this.bncc.listar({ ...filtros, situacao: 'ativas' });
  }

  async obter(atorId: number, id: number) {
    const ator = await this.ator(atorId);
    const manager = this.dataSource.manager;
    const plano = await this.legivel(ator, id);
    const documento = this.revalidar(plano);
    const turmas = await manager.query<Array<{ id: number; nome: string }>>(
      `SELECT t.id, t.nome FROM plano_turma pt JOIN turma t ON t.id = pt.turma_id
        WHERE pt.plano_id = ? ORDER BY t.nome`,
      [plano.id],
    );
    return {
      id: plano.id,
      titulo: plano.titulo,
      tipo: plano.tipo,
      ...(await cabecalhoDoPlano(manager, plano)),
      meu: ehAutor(ator, plano),
      pode_excluir: podeExcluir(ator, plano),
      revisao: plano.revisao,
      updated_at: plano.updated_at,
      documento,
      leitura: await leituraDoPlano(manager, this.s3, documento),
      bncc: await habilidadesPorIds(manager, documento.bncc),
      turmas: turmas.map((t) => ({ id: Number(t.id), nome: t.nome })),
    };
  }

  async criar(atorId: number, dto: CriarPlanoDto) {
    const ator = await this.ator(atorId);
    const titulo = dto.titulo.trim();
    const documento = await this.validar(
      titulo,
      dto.documento,
      ator.empresa_id,
    );
    const salvo = await this.dataSource.transaction(async (manager) => {
      const { modulo, aula } = await this.alvo(manager, dto);
      await conferirHabilidades(manager, documento.bncc);
      const plano = await manager.getRepository(Plano).save(
        manager.getRepository(Plano).create({
          empresa_id: ator.empresa_id,
          autor_id: ator.id,
          tipo: dto.tipo,
          modulo_id: modulo.id,
          aula_id: aula?.id ?? null,
          titulo,
          conteudo: documento,
          revisao: 1,
        }),
      );
      await this.registrar(manager, ator, {
        acao: 'plano.criar',
        plano: plano,
      });
      return plano;
    });
    return { id: salvo.id, revisao: salvo.revisao };
  }

  async atualizar(atorId: number, id: number, dto: SalvarPlanoDto) {
    const ator = await this.ator(atorId);
    const antes = await this.legivel(ator, id);
    assertAutor(ator, antes);
    const titulo = dto.titulo.trim();
    const documento = await this.validar(
      titulo,
      dto.documento,
      ator.empresa_id,
      antes.conteudo,
    );
    const salvo = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Plano);
      const plano = await repo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      assertAutor(ator, plano);
      // Materiais foram conferidos contra `antes`: mudou no meio = conflito.
      if (plano!.revisao !== dto.revisao || plano!.revisao !== antes.revisao)
        throw new ConflictException({
          message: CONFLITO_PLANO,
          revisao: plano!.revisao,
        });
      await conferirHabilidades(manager, documento.bncc, plano!.conteudo.bncc);
      Object.assign(plano!, {
        titulo,
        conteudo: documento,
        revisao: plano!.revisao + 1,
      });
      const gravado = await repo.save(plano!);
      await this.registrar(manager, ator, {
        acao: 'plano.atualizar',
        plano: gravado,
      });
      return gravado;
    });
    return {
      id: salvo.id,
      revisao: salvo.revisao,
      updated_at: salvo.updated_at,
    };
  }

  async excluir(atorId: number, id: number) {
    const ator = await this.ator(atorId);
    await this.dataSource.transaction(async (manager) => {
      const plano = await this.legivel(ator, id, manager);
      if (!podeExcluir(ator, plano)) assertAutor(ator, plano);
      const [{ total }] = await manager.query<Array<{ total: unknown }>>(
        'SELECT COUNT(*) AS total FROM plano_turma WHERE plano_id = ?',
        [plano.id],
      );
      await manager.getRepository(Plano).delete({ id: plano.id });
      await this.registrar(manager, ator, {
        acao: 'plano.excluir',
        plano,
        extra: { turmas: Number(total) },
      });
    });
  }

  /** Cópia na biblioteca de quem pede (inclusive de um plano de colega, pela gestão). */
  async duplicar(atorId: number, id: number) {
    const ator = await this.ator(atorId);
    const copia = await this.dataSource.transaction(async (manager) => {
      const original = await this.legivel(ator, id, manager);
      const plano = await manager.getRepository(Plano).save(
        manager.getRepository(Plano).create({
          empresa_id: original.empresa_id,
          autor_id: ator.id,
          tipo: original.tipo,
          modulo_id: original.modulo_id,
          aula_id: original.aula_id,
          titulo: tituloDaCopia(original.titulo),
          conteudo: this.revalidar(original),
          revisao: 1,
        }),
      );
      await this.registrar(manager, ator, {
        acao: 'plano.duplicar',
        plano,
        extra: { origem_id: original.id },
      });
      return plano;
    });
    return { id: copia.id, revisao: copia.revisao };
  }

  async presignMaterial(atorId: number, contentType: string) {
    const ator = await this.ator(atorId);
    const regra = MATERIAL_TIPOS[contentType as TipoMaterial];
    if (!regra)
      throw new BadRequestException(
        'Envie um PDF ou uma imagem PNG, JPG ou WebP',
      );
    const chave = `planos/${ator.empresa_id}/${randomBytes(12).toString('hex')}.${regra.extensao}`;
    const { url, fields } = await this.s3.generatePresignedUploadPost(
      chave,
      contentType,
      regra.maxBytes,
    );
    return { uploadUrl: url, fields, chave, limiteBytes: regra.maxBytes };
  }

  private registrar(
    manager: EntityManager,
    ator: AtorDaEscola,
    evento: { acao: string; plano: Plano; extra?: Record<string, unknown> },
  ) {
    const { acao, plano, extra = {} } = evento;
    return this.audit.registrar(
      {
        empresaId: ator.empresa_id,
        atorId: ator.id,
        acao,
        alvoTipo: 'plano',
        alvoId: plano.id,
        detalhes: {
          tipo: plano.tipo,
          modulo_id: plano.modulo_id,
          aula_id: plano.aula_id,
          revisao: plano.revisao,
          ...extra,
        },
      },
      manager,
    );
  }
}
