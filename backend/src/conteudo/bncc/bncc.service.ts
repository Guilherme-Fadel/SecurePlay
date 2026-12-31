import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CLAUSULA_ESCAPE_LIKE, padraoLike } from '../../common/utils/like';
import { AuditoriaAulas } from '../admin-aulas/admin-aulas.suporte';
import { BnccHabilidade } from './bncc-habilidade.entity';
import { HabilidadeDto, ListarHabilidadesDto } from './bncc.dto';
import { aplicarOrdenacaoDaGrid } from '../../common/utils/ordenacao-grid';
import { BNCC_LIMITES, limparHabilidade, termoDeBusca } from './bncc.regras';

export interface HabilidadeResumo {
  id: number;
  codigo: string;
  descricao: string;
  eixo: string;
  ano_inicial: number | null;
  ano_final: number | null;
  ativo: boolean;
}

export const resumoDaHabilidade = (h: BnccHabilidade): HabilidadeResumo => ({
  id: h.id,
  codigo: h.codigo,
  descricao: h.descricao,
  eixo: h.eixo,
  ano_inicial: h.ano_inicial,
  ano_final: h.ano_final,
  ativo: !!h.ativo,
});

const CODIGO_REPETIDO = 'Já existe uma habilidade com este código';
const duplicado = (erro: unknown) => {
  const e = erro as { code?: string; driverError?: { code?: string } };
  return (e?.code ?? e?.driverError?.code) === 'ER_DUP_ENTRY';
};

/** Catálogo de habilidades da BNCC (R8) e a marcação delas nas versões das aulas. */
@Injectable()
export class BnccService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly auditoria: AuditoriaAulas,
  ) {}

  async listar(filtros: ListarHabilidadesDto) {
    const pagina = filtros.page ?? 1;
    const consulta = this.dataSource
      .getRepository(BnccHabilidade)
      .createQueryBuilder('h');
    if (filtros.situacao !== 'todas')
      consulta.andWhere('h.ativo = :ativo', { ativo: true });
    const termo = termoDeBusca(filtros.busca);
    if (termo)
      consulta.andWhere(
        `(h.codigo LIKE :termo ${CLAUSULA_ESCAPE_LIKE} OR h.descricao LIKE :termo ${CLAUSULA_ESCAPE_LIKE} OR h.eixo LIKE :termo ${CLAUSULA_ESCAPE_LIKE})`,
        { termo: padraoLike(termo) },
      );
    // CG2 antes de CG10: códigos curtos primeiro, depois a ordem do texto.
    if (
      !aplicarOrdenacaoDaGrid(
        consulta,
        filtros,
        {
          item: ['CHAR_LENGTH(h.codigo)', 'h.codigo'],
          status: '(h.ativo = 0)',
        },
        'h.id',
      )
    )
      consulta
        .addSelect('CHAR_LENGTH(h.codigo)', 'tamanho_codigo')
        .orderBy('tamanho_codigo', 'ASC')
        .addOrderBy('h.codigo', 'ASC');
    const [itens, total] = await consulta
      .skip((pagina - 1) * BNCC_LIMITES.pagina)
      .take(BNCC_LIMITES.pagina)
      .getManyAndCount();
    return {
      items: itens.map(resumoDaHabilidade),
      page: pagina,
      pageSize: BNCC_LIMITES.pagina,
      total,
      totalPages: Math.ceil(total / BNCC_LIMITES.pagina),
    };
  }

  async criar(atorId: number, dto: HabilidadeDto): Promise<HabilidadeResumo> {
    const dados = limparHabilidade(dto, true);
    try {
      return await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(BnccHabilidade);
        if (await repo.exists({ where: { codigo: dados.codigo } }))
          throw new ConflictException(CODIGO_REPETIDO);
        const salva = await repo.save(
          repo.create({
            codigo: dados.codigo,
            descricao: dados.descricao,
            eixo: dados.eixo ?? '',
            ano_inicial: dados.ano_inicial ?? null,
            ano_final: dados.ano_final ?? null,
            ativo: dados.ativo ?? true,
          }),
        );
        await this.auditoria.registrar(
          manager,
          atorId,
          'bncc.criada',
          salva.id,
          { codigo: salva.codigo },
          'bncc',
        );
        return resumoDaHabilidade(salva);
      });
    } catch (erro) {
      if (duplicado(erro)) throw new ConflictException(CODIGO_REPETIDO);
      throw erro;
    }
  }

  async atualizar(
    atorId: number,
    id: number,
    dto: HabilidadeDto,
  ): Promise<HabilidadeResumo> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(BnccHabilidade);
        const atual = await repo.findOne({
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!atual) throw new NotFoundException('Habilidade não encontrada');
        const dados = limparHabilidade(dto, false, atual);
        if (
          dados.codigo &&
          dados.codigo !== atual.codigo &&
          (await repo.exists({ where: { codigo: dados.codigo } }))
        )
          throw new ConflictException(CODIGO_REPETIDO);
        if (Object.keys(dados).length) await repo.update({ id }, dados);
        await this.auditoria.registrar(
          manager,
          atorId,
          'bncc.atualizada',
          id,
          { campos: Object.keys(dados) },
          'bncc',
        );
        return resumoDaHabilidade(await repo.findOneOrFail({ where: { id } }));
      });
    } catch (erro) {
      if (duplicado(erro)) throw new ConflictException(CODIGO_REPETIDO);
      throw erro;
    }
  }
}
