import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DataSource,
  EntityTarget,
  FindOptionsWhere,
  Like,
  ObjectLiteral,
} from 'typeorm';
import { Challenge } from '../../challenge/challenge.entity';
import { Question } from '../../question/question.entity';
import { DataItem } from '../entities/data-item.entity';
import { PhishingSample } from '../entities/phishing-sample.entity';
import {
  ordenarPelaGrid,
  type PedidoDeOrdenacao,
} from '../../common/utils/ordenacao-grid';
import {
  AmostraPhishingDto,
  ItemDadosDto,
  PerguntaDto,
} from './arcade-conteudo.dto';

const TAMANHO_PADRAO = 25;

/** Banco de conteúdo dos jogos: perguntas do Quiz, amostras de phishing e itens de classificação. */
@Injectable()
export class ArcadeConteudoService {
  constructor(@Inject('DATA_SOURCE') private readonly dataSource: DataSource) {}

  private async listar<T extends ObjectLiteral>(
    entidade: EntityTarget<T>,
    busca: { campo: string; q?: string },
    where: FindOptionsWhere<T>,
    page = 1,
    pageSize = TAMANHO_PADRAO,
    ordenacao?: PedidoDeOrdenacao & { tituloSql?: string },
  ) {
    const pagina = Math.max(1, Math.floor(page) || 1);
    const tamanho = Math.min(
      100,
      Math.max(1, Math.floor(pageSize) || TAMANHO_PADRAO),
    );
    const termo = busca.q?.trim().slice(0, 80);
    const filtro = termo
      ? {
          ...where,
          [busca.campo]: Like(`%${termo.replace(/[%_\\]/g, '\\$&')}%`),
        }
      : where;
    const consulta = this.dataSource
      .getRepository(entidade)
      .createQueryBuilder('e')
      .setFindOptions({ where: filtro });
    // Sem pedido do cabeçalho da grid, os mais novos primeiro. "Ativo" vem antes de "Desativado" no A–Z.
    ordenarPelaGrid(
      consulta,
      ordenacao,
      { item: ordenacao?.tituloSql ?? 'e.id', status: '(e.active = 0)' },
      'e.id',
      [['e.id', 'DESC']],
    );
    const [items, total] = await consulta
      .skip((pagina - 1) * tamanho)
      .take(tamanho)
      .getManyAndCount();
    return {
      items,
      page: pagina,
      pageSize: tamanho,
      total,
      totalPages: Math.ceil(total / tamanho),
    };
  }

  desafios() {
    return this.dataSource
      .getRepository(Challenge)
      .find({ select: { id: true, title: true }, order: { id: 'ASC' } });
  }

  listarPerguntas(
    q?: string,
    desafioId?: number,
    page?: number,
    pageSize?: number,
    ordenacao?: PedidoDeOrdenacao,
  ) {
    return this.listar(
      Question,
      { campo: 'text', q },
      desafioId ? { challenge_id: desafioId } : {},
      page,
      pageSize,
      { ...ordenacao, tituloSql: 'e.text' },
    );
  }

  listarAmostras(
    q?: string,
    page?: number,
    pageSize?: number,
    ordenacao?: PedidoDeOrdenacao,
  ) {
    return this.listar(
      PhishingSample,
      { campo: 'explanation', q },
      {},
      page,
      pageSize,
      {
        ...ordenacao,
        // Mesma ordem dos rótulos na tela: E-mail, Mensagem, Site.
        tituloSql: "FIELD(e.kind, 'email', 'message', 'site')",
      },
    );
  }

  listarItens(
    q?: string,
    page?: number,
    pageSize?: number,
    ordenacao?: PedidoDeOrdenacao,
  ) {
    return this.listar(DataItem, { campo: 'label', q }, {}, page, pageSize, {
      ...ordenacao,
      tituloSql: 'e.label',
    });
  }

  private limpar(texto: string) {
    return texto.trim().replace(/\s+/g, ' ');
  }

  private validarPergunta(dto: PerguntaDto) {
    if (dto.correct_index >= dto.options.length)
      throw new BadRequestException(
        'A resposta certa precisa ser uma das alternativas',
      );
    const opcoes = dto.options.map((o) => this.limpar(o));
    if (new Set(opcoes.map((o) => o.toLowerCase())).size !== opcoes.length)
      throw new BadRequestException('As alternativas não podem se repetir');
    return opcoes;
  }

  async salvarPergunta(dto: PerguntaDto, id?: number) {
    const opcoes = this.validarPergunta(dto);
    const desafio = await this.dataSource
      .getRepository(Challenge)
      .findOne({ where: { id: dto.challenge_id } });
    if (!desafio) throw new BadRequestException('Desafio não encontrado');
    const repo = this.dataSource.getRepository(Question);
    const atual = id ? await repo.findOne({ where: { id } }) : repo.create();
    if (!atual) throw new NotFoundException('Pergunta não encontrada');
    Object.assign(atual, {
      challenge_id: dto.challenge_id,
      text: this.limpar(dto.text),
      options: opcoes,
      correct_index: dto.correct_index,
      explanation: dto.explanation ? this.limpar(dto.explanation) : null,
      order: dto.order ?? atual.order ?? 0,
    });
    return repo.save(atual);
  }

  async removerPergunta(id: number) {
    const resultado = await this.dataSource.getRepository(Question).delete(id);
    if (!resultado.affected)
      throw new NotFoundException('Pergunta não encontrada');
    return { sucesso: true };
  }

  async salvarAmostra(dto: AmostraPhishingDto, id?: number) {
    if (!dto.is_phishing && dto.signals.length)
      throw new BadRequestException('Mensagem segura não tem sinais de golpe');
    const repo = this.dataSource.getRepository(PhishingSample);
    const atual = id ? await repo.findOne({ where: { id } }) : repo.create();
    if (!atual) throw new NotFoundException('Amostra não encontrada');
    const conteudo: Record<string, string> = {
      body: this.limpar(dto.content.body),
    };
    for (const campo of ['sender', 'subject', 'url'] as const) {
      const valor = dto.content[campo]?.trim();
      if (valor) conteudo[campo] = valor;
    }
    Object.assign(atual, {
      kind: dto.kind,
      content: conteudo,
      is_phishing: dto.is_phishing,
      signals: [...new Set(dto.signals.map((s) => s.trim().toLowerCase()))],
      explanation: this.limpar(dto.explanation),
      difficulty: dto.difficulty,
      active: dto.active,
    });
    return repo.save(atual);
  }

  async salvarItem(dto: ItemDadosDto, id?: number) {
    const repo = this.dataSource.getRepository(DataItem);
    const atual = id ? await repo.findOne({ where: { id } }) : repo.create();
    if (!atual) throw new NotFoundException('Item não encontrado');
    Object.assign(atual, {
      label: this.limpar(dto.label),
      correct_level: dto.correct_level,
      explanation: this.limpar(dto.explanation),
      active: dto.active,
    });
    return repo.save(atual);
  }
}
