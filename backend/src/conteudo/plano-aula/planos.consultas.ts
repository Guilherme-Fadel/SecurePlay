import type { DataSource } from 'typeorm';
import { Aula } from '../aula/aula.entity';
import { sortAulasByModuleSequence } from '../aula/aula-order';
import { Modulo } from '../modulo/modulo.entity';
import { veTodaAEscola } from '../../auth/permissoes';
import type { ListarPlanosDto } from './plano-aula.dto';
import { orderByDaGrid } from '../../common/utils/ordenacao-grid';
import { dataIso, termoDeBusca, type AtorDaEscola } from './planos.regras';

const POR_PAGINA = 20;

/**
 * Lista da biblioteca: os planos de quem pede; com `de=escola`, direção e
 * coordenação veem os da escola inteira. Nunca sai da escola do ator.
 */
export async function listarPlanos(
  dataSource: DataSource,
  ator: AtorDaEscola,
  f: ListarPlanosDto,
) {
  const page = f.page ?? 1;
  const onde = ['p.empresa_id = ?'];
  const args: unknown[] = [ator.empresa_id];
  if (!(f.de === 'escola' && veTodaAEscola(ator.role))) {
    onde.push('p.autor_id = ?');
    args.push(ator.id);
  }
  if (f.tipo) {
    onde.push('p.tipo = ?');
    args.push(f.tipo);
  }
  if (f.modulo) {
    onde.push('p.modulo_id = ?');
    args.push(f.modulo);
  }
  const termo = termoDeBusca(f.busca);
  if (termo) {
    onde.push('(p.titulo LIKE ? OR m.title LIKE ? OR a.title LIKE ?)');
    args.push(termo, termo, termo);
  }
  const base = `FROM plano p
    JOIN modulo m ON m.id = p.modulo_id
    LEFT JOIN aula a ON a.id = p.aula_id
    LEFT JOIN usuario u ON u.id = p.autor_id
    WHERE ${onde.join(' AND ')}`;
  const [linhas, contagem] = await Promise.all([
    dataSource.query<Record<string, unknown>[]>(
      `SELECT p.id, p.titulo, p.tipo, p.modulo_id, m.title AS modulo_titulo,
              p.aula_id, a.title AS aula_titulo, p.autor_id, u.name AS autor_nome,
              p.updated_at,
              (SELECT COUNT(*) FROM plano_turma pt WHERE pt.plano_id = p.id) AS turmas
         ${base}
        ORDER BY ${
          orderByDaGrid(
            f,
            {
              plano: 'p.titulo',
              autor: 'u.name',
              turmas: 'turmas',
              data: 'p.updated_at',
            },
            'p.id',
          ) ?? 'p.updated_at DESC, p.id DESC'
        }
        LIMIT ${POR_PAGINA} OFFSET ${(page - 1) * POR_PAGINA}`,
      args,
    ),
    dataSource.query<Array<{ total: unknown }>>(
      `SELECT COUNT(*) AS total ${base}`,
      args,
    ),
  ]);
  const total = Number(contagem[0]?.total ?? 0);
  return {
    items: linhas.map((l) => ({
      id: Number(l.id),
      titulo: String(l.titulo),
      tipo: l.tipo as 'modulo' | 'aula',
      modulo: { id: Number(l.modulo_id), titulo: String(l.modulo_titulo) },
      aula:
        l.aula_id === null
          ? null
          : {
              id: Number(l.aula_id),
              titulo: (l.aula_titulo as string | null) ?? '',
            },
      autor:
        l.autor_id === null
          ? null
          : {
              id: Number(l.autor_id),
              nome: (l.autor_nome as string | null) ?? '',
            },
      meu: l.autor_id !== null && Number(l.autor_id) === ator.id,
      turmas: Number(l.turmas),
      updated_at: dataIso(l.updated_at),
    })),
    page,
    pageSize: POR_PAGINA,
    total,
    totalPages: Math.max(1, Math.ceil(total / POR_PAGINA)),
  };
}

/** Módulos e aulas ativos, na ordem do catálogo. */
export async function catalogoDeAlvos(dataSource: DataSource) {
  const [modulos, aulas] = await Promise.all([
    dataSource.getRepository(Modulo).find({
      where: { active: true },
      order: { order: 'ASC', id: 'ASC' },
      select: { id: true, title: true },
    }),
    dataSource.getRepository(Aula).find({
      where: { active: true },
      select: {
        id: true,
        title: true,
        modulo_id: true,
        order: true,
        section_name: true,
      },
    }),
  ]);
  return modulos.map((m) => ({
    id: m.id,
    titulo: m.title,
    aulas: sortAulasByModuleSequence(
      aulas.filter((a) => a.modulo_id === m.id),
    ).map((a) => ({ id: a.id, titulo: a.title })),
  }));
}
