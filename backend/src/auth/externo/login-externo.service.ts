import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { AdminAuditService } from '../../admin/admin-audit.service';
import { RedisService } from '../../redis/redis.service';
import type { Usuario } from '../../usuario/usuario.entity';
import { AuthService } from '../auth.service';
import { Role } from '../roles.enum';
import { senhaUtilizavel } from '../senha-inutilizavel';
import { trocarCodigo, urlDeAutorizacao } from './cliente-oidc';
import { normalizarDominios } from './dominios';
import { IdTokenInvalido } from './id-token';
import { JwksCache, buscaPadrao, type BuscaHttp } from './jwks';
import {
  LOGIN_EXTERNO_TTL_SECONDS,
  assinarTentativa,
  chaveStateUsado,
  lerTentativa,
  novaTentativa,
} from './oauth-state';
import { configGoogle, type ConfigProvedorOidc } from './provedores';
import {
  PAPEIS_LOGIN_EXTERNO,
  RecusaLoginExterno,
  resolverConta,
} from './vinculo-regras';
import { VinculosStore } from './vinculos.store';

/** Busca HTTP usada para o Google (substituída nos testes; nunca chamada real neles). */
export const BUSCA_HTTP = Symbol('BUSCA_HTTP');

const CAPACIDADE_TTL_MS = 60 * 1000;

export const RECUSA_LOGIN_EXTERNO = {
  message:
    'Não foi possível entrar com o Google. Use a conta Google da escola cadastrada no SecurePlay ou entre com e-mail e senha.',
  code: 'login_externo_recusado',
} as const;

export const GOOGLE_INDISPONIVEL = 'Login com Google indisponível.';

export interface StatusVinculo {
  /** O Google está ligado para a escola desta conta. */
  disponivel: boolean;
  vinculado: boolean;
  email: string | null;
  criadoEm: Date | null;
  ultimoUsoEm: Date | null;
}

@Injectable()
export class LoginExternoService {
  private readonly logger = new Logger(LoginExternoService.name);
  private readonly jwks: JwksCache;
  private readonly buscar: BuscaHttp;
  private capacidade: { valor: boolean; expiraEm: number } | null = null;

  constructor(
    private readonly store: VinculosStore,
    private readonly jwt: JwtService,
    private readonly redis: RedisService,
    private readonly auth: AuthService,
    private readonly audit: AdminAuditService,
    @Optional() @Inject(BUSCA_HTTP) buscar?: BuscaHttp,
  ) {
    this.buscar = buscar ?? buscaPadrao;
    this.jwks = new JwksCache(this.buscar);
  }

  config(): ConfigProvedorOidc | null {
    return configGoogle();
  }

  /** Capacidade pública: Google configurado e alguma escola com domínio (sem dizer qual). */
  async capacidades(): Promise<{ loginGoogle: boolean }> {
    if (!this.config()) return { loginGoogle: false };
    const agora = Date.now();
    if (this.capacidade && this.capacidade.expiraEm > agora)
      return { loginGoogle: this.capacidade.valor };
    let valor = false;
    try {
      valor = await this.store.algumaEscolaComDominio();
    } catch {
      valor = false;
    }
    this.capacidade = { valor, expiraEm: agora + CAPACIDADE_TTL_MS };
    return { loginGoogle: valor };
  }

  /** Nova tentativa: URL do Google e o cookie assinado com state, nonce e PKCE. */
  iniciar(): { url: string; cookie: string; ttlSeconds: number } {
    const config = this.config();
    if (!config) throw new NotFoundException(GOOGLE_INDISPONIVEL);
    const tentativa = novaTentativa(config.provedor);
    return {
      url: urlDeAutorizacao(config, tentativa),
      cookie: assinarTentativa(this.jwt, tentativa),
      ttlSeconds: LOGIN_EXTERNO_TTL_SECONDS,
    };
  }

  /**
   * Volta do Google: confere state (uma vez só), troca o código com PKCE, valida o
   * ID token, decide a conta e segue o mesmo caminho do login por senha (MFA ou
   * sessão). Recusas lançam `RecusaLoginExterno`.
   */
  async concluir(code: unknown, state: unknown, cookie: unknown) {
    const config = this.config();
    if (!config) throw new NotFoundException(GOOGLE_INDISPONIVEL);
    try {
      if (typeof code !== 'string' || !code || code.length > 2048)
        throw new RecusaLoginExterno('tentativa_invalida');
      const tentativa = lerTentativa(this.jwt, cookie, config.provedor, state);
      if (!tentativa) throw new RecusaLoginExterno('tentativa_invalida');
      const primeiraVez = await this.redis.acquireLease(
        chaveStateUsado(tentativa.state),
        '1',
        LOGIN_EXTERNO_TTL_SECONDS * 1000,
      );
      if (!primeiraVez) throw new RecusaLoginExterno('tentativa_invalida');

      const identidade = await this.validarIdentidade(config, tentativa, code);
      const { usuario, vinculadoAgora } = await resolverConta(
        this.store,
        config.provedor,
        identidade,
        config.exigeDominioGerenciado,
      );
      if (vinculadoAgora)
        await this.registrar(usuario, 'login_google.vinculado', {
          email: identidade.email,
        });
      // Daqui em diante é o login de sempre: e-mail, senha a definir, MFA ou sessão
      // (último login gravado pelo evento de sessão emitida, como no login por senha).
      return await this.auth.completeSignIn(usuario);
    } catch (erro) {
      if (erro instanceof RecusaLoginExterno)
        this.logger.warn(`Login com Google recusado (${erro.motivo})`);
      throw erro;
    }
  }

  private async validarIdentidade(
    config: ConfigProvedorOidc,
    tentativa: ReturnType<typeof novaTentativa>,
    code: string,
  ) {
    try {
      return await trocarCodigo(config, tentativa, code, {
        buscar: this.buscar,
        jwks: this.jwks,
      });
    } catch (erro) {
      if (erro instanceof IdTokenInvalido) {
        this.logger.warn(erro.message);
        throw new RecusaLoginExterno('id_token_invalido');
      }
      this.logger.error('Falha ao falar com o Google no login');
      throw new ServiceUnavailableException(GOOGLE_INDISPONIVEL);
    }
  }

  private async registrar(
    usuario: Pick<Usuario, 'id' | 'empresa_id'>,
    acao: string,
    detalhes: Record<string, unknown>,
    atorId = usuario.id,
  ) {
    if (!usuario.empresa_id) return;
    await this.audit.registrar({
      empresaId: usuario.empresa_id,
      atorId,
      acao,
      alvoTipo: 'usuario',
      alvoId: usuario.id,
      detalhes: { provedor: 'google', ...detalhes },
    });
  }

  private async statusDe(usuario: Usuario | null): Promise<StatusVinculo> {
    const vinculo = usuario
      ? await this.store.vinculoDoUsuario(usuario.id, 'google')
      : null;
    const disponivel =
      !!this.config() &&
      !!usuario?.empresa_id &&
      PAPEIS_LOGIN_EXTERNO.includes(usuario.role) &&
      (await this.store.dominiosDaEmpresa(usuario.empresa_id)).length > 0;
    return {
      disponivel,
      vinculado: !!vinculo,
      email: vinculo?.email ?? null,
      criadoEm: vinculo?.criado_em ?? null,
      ultimoUsoEm: vinculo?.ultimo_uso_em ?? null,
    };
  }

  /** "Minha conta": a própria pessoa vê o vínculo. */
  async statusProprio(usuarioId: number) {
    return this.statusDe(await this.store.usuarioPorId(usuarioId));
  }

  /** A própria pessoa desvincula, confirmando a senha atual. */
  async desvincularProprio(usuarioId: number, senhaAtual: unknown) {
    const usuario = await this.store.usuarioPorId(usuarioId);
    if (!usuario) throw new NotFoundException('Conta não encontrada.');
    const senhaOk =
      typeof senhaAtual === 'string' &&
      senhaAtual.length > 0 &&
      senhaUtilizavel(usuario.password) &&
      (await bcrypt.compare(senhaAtual, usuario.password));
    if (!senhaOk) throw new BadRequestException('Senha atual inválida');
    if (!(await this.store.removerVinculo(usuario.id, 'google')))
      throw new NotFoundException('Nenhuma conta Google vinculada.');
    await this.registrar(usuario, 'login_google.desvinculado', {
      por: 'proprio',
    });
    return this.statusDe(usuario);
  }

  /** Escola do administrador, vinda do banco (nunca do cliente). */
  private async escolaDoAdmin(adminId: number): Promise<Usuario> {
    const admin = await this.store.usuarioPorId(adminId);
    if (!admin?.empresa_id || admin.role !== Role.ADMIN)
      throw new NotFoundException('Empresa não encontrada para este usuário');
    return admin;
  }

  async dominiosDaEscola(adminId: number) {
    const admin = await this.escolaDoAdmin(adminId);
    return {
      dominios: await this.store.dominiosDaEmpresa(admin.empresa_id),
      googleConfigurado: !!this.config(),
    };
  }

  async salvarDominiosDaEscola(adminId: number, valor: unknown) {
    const dominios = normalizarDominios(valor);
    const admin = await this.escolaDoAdmin(adminId);
    const anterior = await this.store.dominiosDaEmpresa(admin.empresa_id);
    await this.store.salvarDominios(admin.empresa_id, dominios);
    this.capacidade = null;
    if (JSON.stringify(anterior) !== JSON.stringify(dominios))
      await this.audit.registrar({
        empresaId: admin.empresa_id,
        atorId: admin.id,
        acao: 'login_google.dominios_alterados',
        alvoTipo: 'empresa',
        alvoId: admin.empresa_id,
        detalhes: { anterior, atual: dominios },
      });
    return { dominios, googleConfigurado: !!this.config() };
  }

  private async pessoaDaEscola(adminId: number, usuarioId: number) {
    const admin = await this.escolaDoAdmin(adminId);
    const usuario = await this.store.usuarioPorId(usuarioId);
    if (!usuario || usuario.empresa_id !== admin.empresa_id)
      throw new NotFoundException('Usuário não encontrado');
    return { admin, usuario };
  }

  async statusDePessoaDaEscola(adminId: number, usuarioId: number) {
    const { usuario } = await this.pessoaDaEscola(adminId, usuarioId);
    return this.statusDe(usuario);
  }

  /** Administração da escola remove o vínculo de alguém da própria escola. */
  async removerVinculoDePessoaDaEscola(adminId: number, usuarioId: number) {
    const { admin, usuario } = await this.pessoaDaEscola(adminId, usuarioId);
    if (!(await this.store.removerVinculo(usuario.id, 'google')))
      throw new NotFoundException('Nenhuma conta Google vinculada.');
    // A escola tira o acesso pelo Google (conta Google trocada de dono ou
    // comprometida): sessões já abertas por ela não podem seguir valendo.
    await this.store.encerrarSessoes(usuario.id);
    await this.registrar(
      usuario,
      'login_google.desvinculado',
      { por: 'administracao' },
      admin.id,
    );
    return this.statusDe(usuario);
  }
}
