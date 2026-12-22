import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Empresa } from '../../empresa/empresa.entity';
import { Usuario } from '../../usuario/usuario.entity';
import { dominiosDoBanco } from './dominios';
import type { ProvedorExterno } from './provedores';
import { UsuarioLoginExterno } from './usuario-login-externo.entity';
import type { LojaVinculos, VinculoExistente } from './vinculo-regras';

function duplicado(erro: unknown): boolean {
  const e = erro as { code?: unknown; errno?: unknown; driverError?: unknown };
  const driver = (e?.driverError ?? {}) as { code?: unknown; errno?: unknown };
  return (
    e?.code === 'ER_DUP_ENTRY' ||
    e?.errno === 1062 ||
    driver.code === 'ER_DUP_ENTRY' ||
    driver.errno === 1062
  );
}

/** Vínculos externos, contas e domínios da escola no banco. */
@Injectable()
export class VinculosStore implements LojaVinculos {
  constructor(@Inject('DATA_SOURCE') private readonly dataSource: DataSource) {}

  private get vinculos() {
    return this.dataSource.getRepository(UsuarioLoginExterno);
  }

  private get usuarios() {
    return this.dataSource.getRepository(Usuario);
  }

  async vinculoPorSub(
    provedor: ProvedorExterno,
    sub: string,
  ): Promise<VinculoExistente | null> {
    return this.vinculos.findOne({ where: { provedor, sub } });
  }

  async vinculoDoUsuario(usuarioId: number, provedor: ProvedorExterno) {
    return this.vinculos.findOne({
      where: { usuario_id: usuarioId, provedor },
    });
  }

  usuarioPorId(id: number) {
    return this.usuarios.findOne({ where: { id } });
  }

  async usuarioPorEmail(email: string) {
    return this.usuarios.findOne({ where: { email } });
  }

  async dominiosDaEmpresa(empresaId: number): Promise<string[]> {
    const empresa = await this.dataSource.getRepository(Empresa).findOne({
      where: { id: empresaId },
      select: ['id', 'dominios_google'],
    });
    return dominiosDoBanco(empresa?.dominios_google);
  }

  async salvarDominios(empresaId: number, dominios: string[]) {
    await this.dataSource
      .getRepository(Empresa)
      .update(
        { id: empresaId },
        { dominios_google: dominios.length ? dominios : null },
      );
  }

  /** Há ao menos uma escola com domínio cadastrado (sem dizer qual). */
  async algumaEscolaComDominio(): Promise<boolean> {
    const linhas = await this.dataSource.query<unknown[]>(
      'SELECT id FROM empresa WHERE dominios_google IS NOT NULL AND JSON_LENGTH(dominios_google) > 0 LIMIT 1',
    );
    return linhas.length > 0;
  }

  async criarVinculo(dados: {
    usuarioId: number;
    provedor: ProvedorExterno;
    sub: string;
    email: string;
  }): Promise<boolean> {
    try {
      await this.vinculos.insert({
        usuario_id: dados.usuarioId,
        provedor: dados.provedor,
        sub: dados.sub,
        email: dados.email,
        ultimo_uso_em: () => 'CURRENT_TIMESTAMP(6)',
      });
      return true;
    } catch (erro) {
      if (duplicado(erro)) return false;
      throw erro;
    }
  }

  async registrarUso(vinculoId: number) {
    await this.dataSource.query(
      'UPDATE usuario_login_externo SET ultimo_uso_em = NOW(6) WHERE id = ?',
      [vinculoId],
    );
  }

  async removerVinculo(usuarioId: number, provedor: ProvedorExterno) {
    const resultado = await this.vinculos.delete({
      usuario_id: usuarioId,
      provedor,
    });
    return (resultado.affected ?? 0) > 0;
  }

  /** Derruba as sessões abertas da conta (session_version + 1). */
  async encerrarSessoes(usuarioId: number) {
    await this.dataSource.query(
      'UPDATE usuario SET session_version = session_version + 1 WHERE id = ?',
      [usuarioId],
    );
  }
}
