import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, IsNull, LessThan, Or } from 'typeorm';
import { EmailService } from '../registration/email.service';
import { Usuario } from '../usuario/usuario.entity';
import {
  FORMATO_TOKEN,
  hashToken,
  LINK_INVALIDO,
} from '../responsaveis/responsaveis-regras';
import {
  RelatorioEmailPreferencia,
  TipoRelatorioEmail,
} from './relatorio-email-preferencia.entity';
import {
  novaPreferencia,
  tipoDoPapel,
  tokenDescadastro,
} from './relatorios-email-regras';

export const SEM_RELATORIO_NA_CONTA =
  'Esta conta não recebe relatórios por e-mail';

export interface PreferenciaDaConta {
  tipo: TipoRelatorioEmail;
  ativo: boolean;
}

function duplicada(erro: unknown): boolean {
  const e = erro as { code?: string; driverError?: { code?: string } };
  return e?.code === 'ER_DUP_ENTRY' || e?.driverError?.code === 'ER_DUP_ENTRY';
}

/**
 * Preferências dos relatórios agendados (R7): o interruptor da própria conta, o
 * descadastro sem login e a marca idempotente do período. Cada pessoa só lê e
 * muda a própria linha: o id vem sempre da sessão e o tipo, do papel da conta.
 */
@Injectable()
export class RelatoriosEmailPreferenciasService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly email: EmailService,
  ) {}

  private repo() {
    return this.dataSource.getRepository(RelatorioEmailPreferencia);
  }

  /** Linha da pessoa para o tipo, criada ligada se ainda não existe (corrida tolerada). */
  async garantir(
    usuarioId: number,
    tipo: TipoRelatorioEmail,
  ): Promise<RelatorioEmailPreferencia> {
    const existente = await this.repo().findOne({
      where: { usuario_id: usuarioId, tipo },
    });
    if (existente) return existente;
    try {
      await this.repo().insert(novaPreferencia(usuarioId, tipo));
    } catch (erro) {
      if (!duplicada(erro)) throw erro;
    }
    const criada = await this.repo().findOne({
      where: { usuario_id: usuarioId, tipo },
    });
    if (!criada) throw new Error('Preferência de relatório não gravada');
    return criada;
  }

  /**
   * Marca o período antes do envio (atualização condicional): só uma rodada
   * consegue, e só se a pessoa não desligou nem já recebeu o período.
   */
  async reivindicar(
    linha: RelatorioEmailPreferencia,
    periodo: string,
    agora: Date,
  ): Promise<boolean> {
    const resultado = await this.repo().update(
      {
        usuario_id: linha.usuario_id,
        tipo: linha.tipo,
        ativo: true,
        ultimo_periodo: Or(IsNull(), LessThan(periodo)),
      },
      { ultimo_periodo: periodo, ultimo_envio_em: agora },
    );
    return Boolean(resultado.affected);
  }

  /** Envio falhou: devolve a marca anterior para a próxima rodada tentar de novo. */
  async desfazer(
    linha: RelatorioEmailPreferencia,
    periodo: string,
  ): Promise<void> {
    await this.repo().update(
      {
        usuario_id: linha.usuario_id,
        tipo: linha.tipo,
        ultimo_periodo: periodo,
      },
      {
        ultimo_periodo: linha.ultimo_periodo,
        ultimo_envio_em: linha.ultimo_envio_em,
      },
    );
  }

  /** Se a chave do servidor mudou, o hash da linha acompanha antes de um e-mail novo. */
  async conferirDescadastro(linha: RelatorioEmailPreferencia): Promise<void> {
    const hash = hashToken(tokenDescadastro(linha.descadastro_chave));
    if (hash === linha.descadastro_token_hash) return;
    await this.repo().update(
      { usuario_id: linha.usuario_id, tipo: linha.tipo },
      { descadastro_token_hash: hash },
    );
    linha.descadastro_token_hash = hash;
  }

  linkDescadastro(linha: RelatorioEmailPreferencia): string {
    return this.email.siteUrl(
      '/relatorios/descadastrar',
      tokenDescadastro(linha.descadastro_chave),
    );
  }

  cabecalhosDescadastro(
    linha: RelatorioEmailPreferencia,
  ): Record<string, string> {
    return { 'List-Unsubscribe': `<${this.linkDescadastro(linha)}>` };
  }

  /** Tipo do relatório pelo papel atual da conta; outras contas recebem 404. */
  private async tipoDaConta(usuarioId: number): Promise<TipoRelatorioEmail> {
    const usuario = await this.dataSource.getRepository(Usuario).findOne({
      select: { id: true, role: true, active: true },
      where: { id: usuarioId },
    });
    const tipo = usuario?.active ? tipoDoPapel(usuario.role) : null;
    if (!tipo) throw new NotFoundException(SEM_RELATORIO_NA_CONTA);
    return tipo;
  }

  /** Interruptor da própria conta; sem linha = ligado. */
  async daConta(usuarioId: number): Promise<PreferenciaDaConta> {
    const tipo = await this.tipoDaConta(usuarioId);
    const linha = await this.repo().findOne({
      where: { usuario_id: usuarioId, tipo },
    });
    return { tipo, ativo: linha ? Boolean(linha.ativo) : true };
  }

  async definir(
    usuarioId: number,
    ativo: boolean,
    agora: Date = new Date(),
  ): Promise<PreferenciaDaConta> {
    const tipo = await this.tipoDaConta(usuarioId);
    await this.garantir(usuarioId, tipo);
    await this.repo().update(
      { usuario_id: usuarioId, tipo },
      { ativo, desligado_em: ativo ? null : agora },
    );
    return { tipo, ativo };
  }

  /** Um clique, sem login. Repetir continua dando certo; token desconhecido = 404 genérico. */
  async descadastrar(
    token: string,
    agora: Date = new Date(),
  ): Promise<{ sucesso: true; tipo: TipoRelatorioEmail }> {
    if (!FORMATO_TOKEN.test(token ?? ''))
      throw new NotFoundException(LINK_INVALIDO);
    const linha = await this.repo().findOne({
      where: { descadastro_token_hash: hashToken(token) },
    });
    if (!linha) throw new NotFoundException(LINK_INVALIDO);
    if (linha.ativo)
      await this.repo().update(
        { usuario_id: linha.usuario_id, tipo: linha.tipo, ativo: true },
        { ativo: false, desligado_em: agora },
      );
    return { sucesso: true, tipo: linha.tipo };
  }
}
