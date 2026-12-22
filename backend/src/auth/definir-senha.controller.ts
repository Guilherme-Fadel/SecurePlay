import { Body, Controller, Post, Response } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import { RegistrationService } from '../registration/registration.service';
import { SetPasswordDto } from '../registration/registration.controller';
import { UsuarioService } from '../usuario/usuario.service';
import { AuthService } from './auth.service';
import { responderLogin } from './login-response';
import { Public } from './public.decorator';

export const LOGIN_DEPOIS_DA_SENHA_MENSAGEM =
  'Senha definida. Entre com ela para concluir o acesso.';

/**
 * Senha inicial pelo link do e-mail. O link é de uso único (o token é apagado ao
 * definir a senha) e quem o tem já poderia escolher a senha e entrar; por isso a
 * sessão sai aqui mesmo, sem pedir a senha de novo. Gestão (MFA) segue pelo login.
 */
@Controller('registration')
export class DefinirSenhaController {
  constructor(
    private readonly registrationService: RegistrationService,
    private readonly authService: AuthService,
    private readonly usuarioService: UsuarioService,
  ) {}

  @Public()
  @Post('set-password')
  @Throttle({ short: { limit: 5, ttl: 60000 } })
  async setPassword(
    @Body() dto: SetPasswordDto,
    @Response({ passthrough: true }) res: FastifyReply,
  ) {
    const { usuarioId, ...definida } =
      await this.registrationService.setPassword(dto.token, dto.password);
    res.header('Cache-Control', 'private, no-store');
    const login = await this.authService.signInAfterPasswordSetup(usuarioId);
    if (!login)
      return {
        ...definida,
        mensagem: LOGIN_DEPOIS_DA_SENHA_MENSAGEM,
        login_required: true,
      };
    return {
      ...definida,
      ...(await responderLogin(
        login,
        res,
        this.authService,
        this.usuarioService,
      )),
    };
  }
}
