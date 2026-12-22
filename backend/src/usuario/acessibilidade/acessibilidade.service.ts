import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UsuarioPreferenciaAcessibilidade } from './usuario-preferencia-acessibilidade.entity';
import {
  NIVEIS_TEXTO,
  NivelTexto,
  PREFERENCIA_PADRAO,
  PreferenciaAcessibilidade,
  PreferenciaAcessibilidadeDto,
} from './acessibilidade.dto';

/** Linha do banco (tinyint pode chegar como número) para a resposta da API. */
export function paraResposta(
  linha: Partial<UsuarioPreferenciaAcessibilidade> | null | undefined,
): PreferenciaAcessibilidade {
  if (!linha) return { ...PREFERENCIA_PADRAO };
  const texto = Number(linha.texto);
  return {
    texto: (NIVEIS_TEXTO as readonly number[]).includes(texto)
      ? (texto as NivelTexto)
      : 0,
    alto_contraste: Boolean(linha.alto_contraste),
    menos_animacoes: Boolean(linha.menos_animacoes),
    fonte_leitura: Boolean(linha.fonte_leitura),
    leitura_voz: Boolean(linha.leitura_voz),
  };
}

/**
 * Preferências de acessibilidade (P10). Sempre da própria conta: o id vem da
 * sessão, nunca do corpo ou da URL.
 */
@Injectable()
export class AcessibilidadeService {
  constructor(@Inject('DATA_SOURCE') private readonly dataSource: DataSource) {}

  private repo() {
    return this.dataSource.getRepository(UsuarioPreferenciaAcessibilidade);
  }

  async daConta(usuarioId: number): Promise<PreferenciaAcessibilidade> {
    return paraResposta(
      await this.repo().findOne({ where: { usuario_id: usuarioId } }),
    );
  }

  /** Grava o conjunto inteiro (INSERT ... ON DUPLICATE KEY UPDATE, sem trava de leitura). */
  async definir(
    usuarioId: number,
    dto: PreferenciaAcessibilidadeDto,
  ): Promise<PreferenciaAcessibilidade> {
    const valores = paraResposta(dto);
    await this.repo().upsert({ usuario_id: usuarioId, ...valores }, [
      'usuario_id',
    ]);
    return valores;
  }
}
