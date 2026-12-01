import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Request,
  Response,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply } from 'fastify';
import { AuthService } from '../auth.service';
import { Public } from '../public.decorator';
import { Roles } from '../roles.decorator';
import { Role } from '../roles.enum';
import { MFA_CHALLENGE_COOKIE } from './mfa-challenge';
import { MfaRecoveryResetDto, MfaRecoveryStartDto } from './mfa-recovery.dto';
import { MfaRecoveryService } from './mfa-recovery.service';

type AdminRequest = { user: { userId: number } };

/** Console: só platform_admin aciona a recuperação (RolesGuard global barra os demais). */
@Controller('platform/admin/empresas/:empresaId/usuarios/:usuarioId/mfa')
@Roles(Role.PLATFORM_ADMIN)
export class MfaRecoveryAdminController {
  constructor(private readonly recovery: MfaRecoveryService) {}

  @Post('recuperar')
  @HttpCode(HttpStatus.OK)
  @Throttle({ short: { limit: 5, ttl: 60000 } })
  async recuperar(
    @Request() req: AdminRequest,
    @Param('empresaId', ParseIntPipe) empresaId: number,
    @Param('usuarioId', ParseIntPipe) usuarioId: number,
    @Body() dto: MfaRecoveryResetDto,
  ) {
    return this.recovery.reset({
      actorId: req.user.userId,
      empresaId,
      targetId: usuarioId,
      code: dto.code,
    });
  }
}

/** Link do e-mail: rota pública que só emite o desafio de cadastro do MFA. */
@Controller('auth/mfa/recovery')
export class MfaRecoveryController {
  constructor(
    private readonly recovery: MfaRecoveryService,
    private readonly authService: AuthService,
  ) {}

  @Public()
  @Post()
  @HttpCode(HttpStatus.OK)
  @Throttle({ short: { limit: 5, ttl: 60000 } })
  async start(
    @Body() dto: MfaRecoveryStartDto,
    @Response({ passthrough: true }) res: FastifyReply,
  ) {
    const challenge = await this.recovery.start(dto);
    res.setCookie(
      MFA_CHALLENGE_COOKIE,
      challenge.token,
      this.authService.challengeCookieOptions(challenge.ttlSeconds),
    );
    res.header('Cache-Control', 'private, no-store');
    return {
      requiresMfa: true,
      mfaSetupRequired: true,
      message: 'Cadastre o aplicativo autenticador para concluir a recuperação.',
    };
  }
}
