import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Usuario } from '../usuario/usuario.entity';
import { TurmaAcessoService } from '../turma/turma-acesso.service';
import { Paginado, normalizarPaginacao } from '../turma/turma-consultas';
import { percentualDeAcerto, type PosicaoNoPlacar } from './ao-vivo-regras';
import type { SalaEstado } from './ao-vivo.tipos';
import { SalaAoVivo, type PerguntaRegistrada } from './sala-ao-vivo.entity';
import { SalaAoVivoResultado } from './sala-ao-vivo-resultado.entity';

export const RELATORIO_NAO_ENCONTRADO = 'Sala ao vivo não encontrada';

export interface SalaEncerradaResumo {
  id: number;
  fonte: SalaAoVivo['fonte'];
  fonte_titulo: string;
  tempo_pergunta: number;
  total_perguntas: number;
  participantes: number;
  acerto_medio: number;
  iniciada_em: string;
  encerrada_em: string;
}

export interface SalaEncerradaDetalhe extends SalaEncerradaResumo {
  perguntas: Array<PerguntaRegistrada & { percentual: number }>;
  /** Só para a gestão: nome real e o apelido mostrado aos colegas (regra S10). */
  alunos: Array<{
    id: number;
    name: string;
    apelido: string;
    posicao: number;
    pontos: number;
    acertos: number;
    respondidas: number;
  }>;
}

function duplicado(error: unknown): boolean {
  const codigo = (error as { code?: string })?.code;
  const doDriver = (error as { driverError?: { code?: string } })?.driverError
    ?.code;
  return codigo === 'ER_DUP_ENTRY' || doDriver === 'ER_DUP_ENTRY';
}

function acertoMedio(perguntas: PerguntaRegistrada[]): number {
  const respostas = perguntas.reduce((soma, p) => soma + p.respostas, 0);
  const acertos = perguntas.reduce((soma, p) => soma + p.acertos, 0);
  return percentualDeAcerto(acertos, respostas);
}

function resumo(sala: SalaAoVivo): SalaEncerradaResumo {
  return {
    id: sala.id,
    fonte: sala.fonte,
    fonte_titulo: sala.fonte_titulo,
    tempo_pergunta: sala.tempo_pergunta,
    total_perguntas: sala.total_perguntas,
    participantes: sala.participantes,
    acerto_medio: acertoMedio(sala.perguntas ?? []),
    iniciada_em: new Date(sala.iniciada_em).toISOString(),
    encerrada_em: new Date(sala.encerrada_em).toISOString(),
  };
}

/** Resultado final das salas ao vivo no MySQL (o andamento fica no Redis). */
@Injectable()
export class AoVivoRegistroService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly acesso: TurmaAcessoService,
  ) {}

  /** Grava a sala e a pontuação de cada aluno; repetir o encerramento não duplica. */
  async gravar(
    sala: SalaEstado,
    placar: PosicaoNoPlacar[],
    agora: number,
  ): Promise<number> {
    const fechadas = sala.perguntas
      .map((pergunta, indice) => ({ pergunta, fechada: sala.fechadas[indice] }))
      .filter((item) => !!item.fechada);
    const perguntas: PerguntaRegistrada[] = fechadas.map(
      ({ pergunta, fechada }) => ({
        texto: pergunta.texto,
        alternativas: pergunta.alternativas,
        correta: pergunta.correta,
        distribuicao: fechada.distribuicao,
        respostas: fechada.respostas,
        acertos: fechada.acertos,
      }),
    );
    try {
      return await this.dataSource.transaction(async (manager) => {
        const registro = await manager.getRepository(SalaAoVivo).save(
          manager.getRepository(SalaAoVivo).create({
            chave: sala.id,
            turma_id: sala.turmaId,
            criado_por: sala.criadoPor,
            fonte: sala.fonte.tipo,
            fonte_id: sala.fonte.id,
            fonte_titulo: sala.fonte.titulo.slice(0, 150),
            tempo_pergunta: sala.tempoSegundos,
            total_perguntas: perguntas.length,
            participantes: placar.length,
            perguntas,
            iniciada_em: new Date(sala.iniciadaEm ?? sala.criadaEm),
            encerrada_em: new Date(agora),
          }),
        );
        if (placar.length)
          await manager.getRepository(SalaAoVivoResultado).insert(
            placar.map((linha) => {
              const pontuacao = sala.placar[String(linha.usuarioId)];
              return {
                sala_id: registro.id,
                usuario_id: linha.usuarioId,
                apelido: linha.apelido.slice(0, 40),
                posicao: linha.posicao,
                pontos: linha.pontos,
                acertos: linha.acertos,
                respondidas: pontuacao?.respondidas ?? 0,
              };
            }),
          );
        return registro.id;
      });
    } catch (error) {
      if (!duplicado(error)) throw error;
      const existente = await this.dataSource
        .getRepository(SalaAoVivo)
        .findOne({ select: { id: true }, where: { chave: sala.id } });
      if (!existente) throw error;
      return existente.id;
    }
  }

  /** Salas encerradas da turma, da mais recente para a mais antiga. */
  async listar(
    atorId: number,
    turmaId: number,
    filtros: { page?: number; pageSize?: number },
  ): Promise<Paginado<SalaEncerradaResumo>> {
    const turma = await this.turmaVisivel(atorId, turmaId);
    const { page, pageSize } = normalizarPaginacao(filtros);
    const [salas, total] = await this.dataSource
      .getRepository(SalaAoVivo)
      .findAndCount({
        where: { turma_id: turma.id },
        order: { encerrada_em: 'DESC', id: 'DESC' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
    return {
      items: salas.map(resumo),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  /** Relatório de uma sala: % de acerto por pergunta e pontuação por aluno. */
  async detalhe(
    atorId: number,
    turmaId: number,
    salaId: number,
  ): Promise<SalaEncerradaDetalhe> {
    const turma = await this.turmaVisivel(atorId, turmaId);
    const sala = await this.dataSource
      .getRepository(SalaAoVivo)
      .findOne({ where: { id: salaId, turma_id: turma.id } });
    if (!sala) throw new NotFoundException(RELATORIO_NAO_ENCONTRADO);
    const linhas = await this.dataSource
      .getRepository(SalaAoVivoResultado)
      .createQueryBuilder('r')
      .innerJoin(Usuario, 'u', 'u.id = r.usuario_id')
      .select('r.usuario_id', 'id')
      .addSelect('u.name', 'name')
      .addSelect('r.apelido', 'apelido')
      .addSelect('r.posicao', 'posicao')
      .addSelect('r.pontos', 'pontos')
      .addSelect('r.acertos', 'acertos')
      .addSelect('r.respondidas', 'respondidas')
      .where('r.sala_id = :salaId', { salaId: sala.id })
      .orderBy('r.posicao', 'ASC')
      .addOrderBy('u.name', 'ASC')
      .getRawMany<Record<string, string | number>>();
    return {
      ...resumo(sala),
      perguntas: (sala.perguntas ?? []).map((pergunta) => ({
        ...pergunta,
        percentual: percentualDeAcerto(pergunta.acertos, pergunta.respostas),
      })),
      alunos: linhas.map((linha) => ({
        id: Number(linha.id),
        name: String(linha.name),
        apelido: String(linha.apelido),
        posicao: Number(linha.posicao),
        pontos: Number(linha.pontos),
        acertos: Number(linha.acertos),
        respondidas: Number(linha.respondidas),
      })),
    };
  }

  /** Leitura: inclui o suporte da plataforma (só leitura). */
  private async turmaVisivel(atorId: number, turmaId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    return this.acesso.assertPodeVerTurma(ator, turmaId);
  }
}
