import { NotFoundException } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { Aula } from '../../conteudo/aula/aula.entity';
import {
  ArcadeGame,
  ArcadeGameType,
} from '../../arcade/entities/arcade-game.entity';
import { Empresa } from '../../empresa/empresa.entity';
import { resolveCompanyParameters } from '../../config/features';
import { Turma } from '../entities/turma.entity';
import { carregarJornada } from '../jornada-edicao-leitura';
import { TurmaTarefa } from './turma-tarefa.entity';
import { ContagemTarefa, contar } from './tarefas-regras';
import { alunosAtivos, conclusoes } from './tarefas-progresso';

export const TAREFA_NAO_ENCONTRADA = 'Tarefa não encontrada';

export type SituacaoDaTarefa =
  | 'agendada'
  | 'em_andamento'
  | 'encerrada'
  | 'cancelada';

export interface TarefaResumo {
  id: number;
  tipo: 'aula' | 'jogo';
  aula_id: number | null;
  modulo_id: number | null;
  game_key: string | null;
  /** Título escolhido pelo professor ou, sem ele, o nome da aula/jogo. */
  titulo: string;
  titulo_personalizado: boolean;
  alvo_nome: string;
  instrucao: string | null;
  comeca_em: string;
  prazo: string;
  status: 'aberta' | 'cancelada';
  situacao: SituacaoDaTarefa;
  contagem: ContagemTarefa;
}

export interface OpcoesDeTarefa {
  aulas: Array<{
    aula_id: number;
    titulo: string;
    modulo_titulo: string;
    estado: 'fechada' | 'agendada' | 'aberta';
    abre_em: string | null;
  }>;
  jogos: Array<{ game_key: string; titulo: string }>;
}

/** Nome da aula (com módulo) e do jogo de cada tarefa, para título padrão e link. */
export interface Alvos {
  aulas: Map<number, { titulo: string; modulo_id: number }>;
  jogos: Map<string, string>;
}

/** Sempre pela turma já autorizada: id de tarefa de outra turma responde 404. */
export async function carregarTarefa(
  manager: EntityManager,
  turmaId: number,
  tarefaId: number,
): Promise<TurmaTarefa> {
  const tarefa = await manager
    .getRepository(TurmaTarefa)
    .findOne({ where: { id: tarefaId, turma_id: turmaId } });
  if (!tarefa) throw new NotFoundException(TAREFA_NAO_ENCONTRADA);
  return tarefa;
}

/** Jogos ativos do arcade que registram partida no servidor e estão liberados para a escola. */
export async function jogosDaEscola(
  manager: EntityManager,
  empresaId: number,
): Promise<ArcadeGame[]> {
  const empresa = await manager
    .getRepository(Empresa)
    .findOne({ where: { id: empresaId } });
  const liberados: string[] = resolveCompanyParameters(
    empresa?.parametros_funcionalidades,
  ).enabledGames;
  if (!liberados.length) return [];
  const jogos = await manager.getRepository(ArcadeGame).find({
    where: { slug: In(liberados), active: true },
    order: { id: 'ASC' },
  });
  return jogos.filter((jogo) => jogo.game_type !== ArcadeGameType.CLIENT_ONLY);
}

export async function carregarAlvos(
  manager: EntityManager,
  tarefas: TurmaTarefa[],
): Promise<Alvos> {
  const aulaIds = [
    ...new Set(tarefas.flatMap((t) => (t.aula_id ? [t.aula_id] : []))),
  ];
  const slugs = [
    ...new Set(tarefas.flatMap((t) => (t.game_key ? [t.game_key] : []))),
  ];
  const [aulas, jogos] = await Promise.all([
    aulaIds.length
      ? manager.getRepository(Aula).find({
          select: { id: true, title: true, modulo_id: true },
          where: { id: In(aulaIds) },
        })
      : Promise.resolve([] as Aula[]),
    slugs.length
      ? manager.getRepository(ArcadeGame).find({
          select: { slug: true, title: true },
          where: { slug: In(slugs) },
        })
      : Promise.resolve([] as ArcadeGame[]),
  ]);
  return {
    aulas: new Map(
      aulas.map((aula) => [
        aula.id,
        { titulo: aula.title, modulo_id: aula.modulo_id },
      ]),
    ),
    jogos: new Map(jogos.map((jogo) => [jogo.slug, jogo.title])),
  };
}

export function nomeDoAlvo(tarefa: TurmaTarefa, alvos: Alvos): string {
  if (tarefa.tipo === 'aula')
    return (
      (tarefa.aula_id && alvos.aulas.get(tarefa.aula_id)?.titulo) || 'Aula'
    );
  return (tarefa.game_key && alvos.jogos.get(tarefa.game_key)) || 'Jogo';
}

export function tituloDe(tarefa: TurmaTarefa, alvos: Alvos): string {
  return tarefa.titulo || nomeDoAlvo(tarefa, alvos);
}

export function moduloDe(tarefa: TurmaTarefa, alvos: Alvos): number | null {
  return tarefa.aula_id
    ? (alvos.aulas.get(tarefa.aula_id)?.modulo_id ?? null)
    : null;
}

/** Conclusão antiga sem data fica como época zero: não expõe data falsa. */
export function dataDeConclusao(feitaEm: Date | null): string | null {
  return feitaEm && feitaEm.getTime() > 0 ? feitaEm.toISOString() : null;
}

function situacaoDe(tarefa: TurmaTarefa, agora: Date): SituacaoDaTarefa {
  if (tarefa.status === 'cancelada') return 'cancelada';
  if (tarefa.prazo.getTime() <= agora.getTime()) return 'encerrada';
  if (tarefa.comeca_em.getTime() > agora.getTime()) return 'agendada';
  return 'em_andamento';
}

export function montarResumo(
  tarefa: TurmaTarefa,
  alvos: Alvos,
  contagem: ContagemTarefa,
  agora: Date,
): TarefaResumo {
  return {
    id: tarefa.id,
    tipo: tarefa.tipo,
    aula_id: tarefa.aula_id,
    modulo_id: moduloDe(tarefa, alvos),
    game_key: tarefa.game_key,
    titulo: tituloDe(tarefa, alvos),
    titulo_personalizado: !!tarefa.titulo,
    alvo_nome: nomeDoAlvo(tarefa, alvos),
    instrucao: tarefa.instrucao,
    comeca_em: tarefa.comeca_em.toISOString(),
    prazo: tarefa.prazo.toISOString(),
    status: tarefa.status,
    situacao: situacaoDe(tarefa, agora),
    contagem,
  };
}

/** Resumo com contagens sobre os alunos ativos de hoje da turma. */
export async function resumir(
  manager: EntityManager,
  turma: Turma,
  tarefas: TurmaTarefa[],
  agora: Date,
): Promise<TarefaResumo[]> {
  if (!tarefas.length) return [];
  const alunos = (await alunosAtivos(manager, turma.id, turma.empresa_id)).map(
    (aluno) => aluno.id,
  );
  const [feitas, alvos] = await Promise.all([
    conclusoes(manager, tarefas, alunos),
    carregarAlvos(manager, tarefas),
  ]);
  return tarefas.map((tarefa) =>
    montarResumo(
      tarefa,
      alvos,
      contar(
        alunos,
        feitas.get(tarefa.id) ?? new Map<number, Date>(),
        tarefa.prazo,
      ),
      agora,
    ),
  );
}

function estadoDaAbertura(
  abreEm: Date | undefined,
  agora: Date,
): 'fechada' | 'agendada' | 'aberta' {
  if (!abreEm) return 'fechada';
  return abreEm <= agora ? 'aberta' : 'agendada';
}

/** Aulas da jornada da turma (com estado de abertura) e jogos liberados para a escola. */
export async function opcoesDaTurma(
  manager: EntityManager,
  turma: Turma,
  agora: Date,
): Promise<OpcoesDeTarefa> {
  const [jornada, jogos] = await Promise.all([
    carregarJornada(manager, turma.id),
    jogosDaEscola(manager, turma.empresa_id),
  ]);
  return {
    aulas: jornada.modulos.flatMap(({ modulo, aulas }) =>
      aulas.map((aula) => {
        const abreEm = jornada.aberturas.get(aula.id);
        return {
          aula_id: aula.id,
          titulo: aula.title,
          modulo_titulo: modulo.title,
          estado: estadoDaAbertura(abreEm, agora),
          abre_em: abreEm?.toISOString() ?? null,
        };
      }),
    ),
    jogos: jogos.map((jogo) => ({ game_key: jogo.slug, titulo: jogo.title })),
  };
}
