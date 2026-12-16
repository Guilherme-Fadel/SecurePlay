import { Inject, Injectable } from '@nestjs/common';
import { In, Like, Repository } from 'typeorm';
import { Notification } from './notification.entity';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsUUID,
  Min,
} from 'class-validator';

/**
 * Avisos da Home do aluno (janela de novidades) vêm das próprias notificações:
 * "novo" = notificação ainda não lida com a chave do aviso. Ao fechar a janela,
 * as notificações desses avisos ficam lidas, em qualquer aparelho da conta.
 */
export const PREFIXO_AVISO = {
  sala: 'sala-ao-vivo:',
  tarefa: 'tarefa-nova:',
  desafio: 'desafio-inicio:',
} as const;

export const MAXIMO_POR_TIPO = 50;

export interface AvisosDaHome {
  salas: string[];
  tarefas: number[];
  desafios: number[];
}

/** Corpo do PATCH: avisos que a janela de novidades acabou de mostrar. */
export class LerAvisosDaHomeDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAXIMO_POR_TIPO)
  @IsUUID('4', { each: true })
  salas?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAXIMO_POR_TIPO)
  @IsInt({ each: true })
  @Min(1, { each: true })
  tarefas?: number[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAXIMO_POR_TIPO)
  @IsInt({ each: true })
  @Min(1, { each: true })
  desafios?: number[];
}

/** Separa as chaves das notificações não lidas em ids por tipo de aviso. */
export function avisosDasChaves(chaves: Array<string | null>): AvisosDaHome {
  const avisos: AvisosDaHome = { salas: [], tarefas: [], desafios: [] };
  for (const chave of chaves) {
    if (!chave) continue;
    if (chave.startsWith(PREFIXO_AVISO.sala))
      avisos.salas.push(chave.slice(PREFIXO_AVISO.sala.length));
    else if (chave.startsWith(PREFIXO_AVISO.tarefa)) {
      const id = Number(chave.slice(PREFIXO_AVISO.tarefa.length));
      if (Number.isSafeInteger(id) && id > 0) avisos.tarefas.push(id);
    } else if (chave.startsWith(PREFIXO_AVISO.desafio)) {
      const id = Number(chave.slice(PREFIXO_AVISO.desafio.length));
      if (Number.isSafeInteger(id) && id > 0) avisos.desafios.push(id);
    }
  }
  return avisos;
}

export function chavesDosAvisos(dto: LerAvisosDaHomeDto): string[] {
  return [
    ...(dto.salas ?? []).map((id) => `${PREFIXO_AVISO.sala}${id}`),
    ...(dto.tarefas ?? []).map((id) => `${PREFIXO_AVISO.tarefa}${id}`),
    ...(dto.desafios ?? []).map((id) => `${PREFIXO_AVISO.desafio}${id}`),
  ];
}

/** Leitura e baixa dos avisos da Home nas notificações do próprio aluno. */
@Injectable()
export class AvisosDaHomeService {
  constructor(
    @Inject('NOTIFICATION_REPOSITORY')
    private readonly notificacoes: Repository<Notification>,
  ) {}

  /** Avisos ainda não lidos (sala aberta, tarefa nova, desafio novo). */
  async naoLidos(usuarioId: number): Promise<AvisosDaHome> {
    const linhas = await this.notificacoes.find({
      select: { id: true, group_key: true },
      where: Object.values(PREFIXO_AVISO).map((prefixo) => ({
        usuario_id: usuarioId,
        readed: false,
        group_key: Like(`${prefixo}%`),
      })),
      order: { created_at: 'DESC', id: 'DESC' },
      take: 200,
    });
    return avisosDasChaves(linhas.map((linha) => linha.group_key));
  }

  /** Marca como lidas as notificações dos avisos mostrados (sempre da própria conta). */
  async ler(usuarioId: number, dto: LerAvisosDaHomeDto): Promise<void> {
    const chaves = chavesDosAvisos(dto);
    if (!chaves.length) return;
    await this.notificacoes.update(
      { usuario_id: usuarioId, group_key: In(chaves), readed: false },
      { readed: true },
    );
  }

  /** Aviso que deixou de valer (ex.: sala ao vivo encerrada): fica lido para todos. */
  async lerGrupo(groupKey: string): Promise<void> {
    await this.notificacoes.update(
      { group_key: groupKey, readed: false },
      { readed: true },
    );
  }
}
