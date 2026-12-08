import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  Request,
  Response,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import { UsuarioService } from '../../usuario/usuario.service';
import { AuthService } from '../auth.service';
import { responderLogin } from '../login-response';
import { EscritaDaPropriaConta, papeisCom } from '../permissoes';
import { Public } from '../public.decorator';
import { Roles } from '../roles.decorator';
import type { AuthenticatedRequest } from '../session';
import {
  CallbackDiretoQuery,
  CallbackExternoDto,
  DesvincularExternoDto,
  DominiosGoogleDto,
} from './login-externo.dto';
import {
  LoginExternoService,
  RECUSA_LOGIN_EXTERNO,
} from './login-externo.service';
import { LOGIN_EXTERNO_COOKIE } from './oauth-state';
import { CAMINHO_RETORNO_FRONTEND, origemDoSite } from './provedores';
import { RecusaLoginExterno } from './vinculo-regras';

type RequestWithCookies = { cookies?: Record<string, string | undefined> };

/** Resultado do callback direto, lido pela página /login/google do site. */
export type ResultadoRetorno =
  | 'ok'
  | 'mfa'
  | 'mfa_cadastro'
  | 'senha'
  | 'mfa_recuperacao'
  | 'cancelado'
  | 'recusado'
  | 'indisponivel';

/**
 * Login pela escola (A8): Google Workspace por OpenID Connect com PKCE.
 *
 * Fluxo padrão (com o proxy `/api` do site): `POST /auth/google/inicio` devolve a
 * URL do Google e grava o cookie da tentativa; o Google volta para a página
 * `/login/google` do site, que envia `code` e `state` a `POST /auth/google/callback`.
 * Fluxo direto (GOOGLE_OAUTH_REDIRECT_URI apontando para a API): o Google volta
 * em `GET /auth/google/callback`, que responde com redirecionamento fixo para
 * `/login/google?resultado=...` do PUBLIC_SITE_URL, sem token na URL.
 */
@Controller('auth')
export class LoginExternoController {
  constructor(
    private readonly loginExterno: LoginExternoService,
    private readonly authService: AuthService,
    private readonly usuarioService: UsuarioService,
  ) {}

  private cookieTentativa() {
    const base = this.authService.cookieOptions;
    // A volta do Google é navegação entre sites: `strict` não levaria o cookie.
    const sameSite = base.sameSite === 'none' ? 'none' : 'lax';
    return {
      ...base,
      sameSite,
      secure: base.secure || sameSite === 'none',
    } as const;
  }

  private limparTentativa(res: FastifyReply) {
    res.clearCookie(LOGIN_EXTERNO_COOKIE, {
      ...this.cookieTentativa(),
      maxAge: undefined,
    });
  }

  /** Capacidades públicas da tela de login. Não revela escolas. */
  @Public()
  @Get('capacidades')
  async capacidades(@Response({ passthrough: true }) res: FastifyReply) {
    res.header('Cache-Control', 'public, max-age=60');
    return this.loginExterno.capacidades();
  }

  @Public()
  @Post('google/inicio')
  @HttpCode(HttpStatus.OK)
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  inicio(@Response({ passthrough: true }) res: FastifyReply) {
    const { url, cookie, ttlSeconds } = this.loginExterno.iniciar();
    res.setCookie(LOGIN_EXTERNO_COOKIE, cookie, {
      ...this.cookieTentativa(),
      maxAge: ttlSeconds,
    });
    res.header('Cache-Control', 'private, no-store');
    return { url };
  }

  @Public()
  @Post('google/callback')
  @HttpCode(HttpStatus.OK)
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  async callback(
    @Req() req: RequestWithCookies,
    @Body() dto: CallbackExternoDto,
    @Response({ passthrough: true }) res: FastifyReply,
  ) {
    const cookie = req.cookies?.[LOGIN_EXTERNO_COOKIE];
    this.limparTentativa(res);
    res.header('Cache-Control', 'private, no-store');
    try {
      const result = await this.loginExterno.concluir(
        dto.code,
        dto.state,
        cookie,
      );
      return await responderLogin(
        result,
        res,
        this.authService,
        this.usuarioService,
      );
    } catch (erro) {
      if (erro instanceof RecusaLoginExterno)
        throw new UnauthorizedException({ ...RECUSA_LOGIN_EXTERNO });
      throw erro;
    }
  }

  @Public()
  @Get('google/callback')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  async callbackDireto(
    @Req() req: RequestWithCookies,
    @Query() query: CallbackDiretoQuery,
    @Response() res: FastifyReply,
  ) {
    const cookie = req.cookies?.[LOGIN_EXTERNO_COOKIE];
    this.limparTentativa(res);
    res.header('Cache-Control', 'private, no-store');
    const site = origemDoSite();
    if (!site)
      return res
        .status(HttpStatus.SERVICE_UNAVAILABLE)
        .send({ message: 'Login com Google indisponível.' });
    const resultado = await this.resultadoDireto(query, cookie, res);
    // Destino fixo: origem do PUBLIC_SITE_URL + /login/google. Nada vem da requisição.
    const destino = new URL(CAMINHO_RETORNO_FRONTEND, site);
    destino.searchParams.set('resultado', resultado);
    return res.redirect(destino.toString(), HttpStatus.FOUND);
  }

  private async resultadoDireto(
    query: CallbackDiretoQuery,
    cookie: string | undefined,
    res: FastifyReply,
  ): Promise<ResultadoRetorno> {
    if (query.error) return 'cancelado';
    try {
      const result = await this.loginExterno.concluir(
        query.code,
        query.state,
        cookie,
      );
      await responderLogin(result, res, this.authService, {
        // No modo direto os dados da conta são lidos depois por /auth/me.
        getUsuarioDados: () => Promise.resolve(null as never),
      });
      if (result.requiresPasswordSetup) return 'senha';
      if (result.requiresMfaRecovery) return 'mfa_recuperacao';
      if (result.requiresMfa)
        return result.mfaSetupRequired ? 'mfa_cadastro' : 'mfa';
      if (result.requiresEmailVerification) return 'recusado';
      return 'ok';
    } catch (erro) {
      if (erro instanceof RecusaLoginExterno) return 'recusado';
      if (erro instanceof HttpException && erro.getStatus() < 500)
        return 'recusado';
      return 'indisponivel';
    }
  }

  /** "Minha conta": vínculo com o Google da própria pessoa. */
  @Get('google/vinculo')
  async vinculo(
    @Request() req: AuthenticatedRequest,
    @Response({ passthrough: true }) res: FastifyReply,
  ) {
    res.header('Cache-Control', 'private, no-store');
    return this.loginExterno.statusProprio(req.user.userId);
  }

  @Post('google/desvincular')
  @EscritaDaPropriaConta()
  @HttpCode(HttpStatus.OK)
  @Throttle({ short: { limit: 5, ttl: 60000 } })
  async desvincular(
    @Request() req: AuthenticatedRequest,
    @Body() dto: DesvincularExternoDto,
  ) {
    return this.loginExterno.desvincularProprio(
      req.user.userId,
      dto.senhaAtual,
    );
  }
}

type AdminRequest = { user: { userId: number } };

/** Administração da escola: domínios aceitos e vínculos das pessoas da escola. */
@Controller('admin/empresa')
@Roles(...papeisCom('escola.gerir'))
export class LoginExternoAdminController {
  constructor(private readonly loginExterno: LoginExternoService) {}

  @Get('login-google')
  dominios(@Request() req: AdminRequest) {
    return this.loginExterno.dominiosDaEscola(req.user.userId);
  }

  @Put('login-google')
  @Throttle({ short: { limit: 10, ttl: 60000 } })
  salvarDominios(@Request() req: AdminRequest, @Body() dto: DominiosGoogleDto) {
    return this.loginExterno.salvarDominiosDaEscola(
      req.user.userId,
      dto.dominios,
    );
  }

  @Get('usuarios/:id/login-google')
  vinculoDaPessoa(
    @Request() req: AdminRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.loginExterno.statusDePessoaDaEscola(req.user.userId, id);
  }

  @Delete('usuarios/:id/login-google')
  removerVinculo(
    @Request() req: AdminRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.loginExterno.removerVinculoDePessoaDaEscola(
      req.user.userId,
      id,
    );
  }
}
