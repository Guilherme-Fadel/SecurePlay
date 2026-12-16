import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  Delete,
  Param,
  Patch,
  Request,
  ForbiddenException,
  HttpCode,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ResultadoDto } from 'src/resultado.dto';
import { NotificationService } from './notification.service';
import {
  CreateNotificationDto,
  NotificationResponseDto,
} from './dto/notification.dto';
import { Roles } from 'src/auth/roles.decorator';
import { Role } from 'src/auth/roles.enum';
import { EscritaDaPropriaConta } from '../auth/permissoes';
import { AvisosDaHomeService, LerAvisosDaHomeDto } from './avisos-da-home';

@Controller('notification')
export class NotificationController {
  constructor(
    private readonly notificationService: NotificationService,
    private readonly avisosDaHome: AvisosDaHomeService,
  ) {}

  @Post('criar')
  @Roles(Role.ADMIN, Role.PLATFORM_ADMIN)
  async criarNotification(
    @Body() data: CreateNotificationDto,
    @Request() req: any,
  ): Promise<ResultadoDto> {
    return this.notificationService.createForActor(data, req.user.userId);
  }

  @Get('buscar')
  async buscarNotification(
    @Query('id') id: string,
    @Request() req: any,
  ): Promise<NotificationResponseDto[]> {
    const usuarioId = Number(id);

    if (!id || isNaN(usuarioId)) {
      throw new ForbiddenException('ID do usuário é obrigatório');
    }

    return this.notificationService.getNotificationForActor(
      usuarioId,
      req.user.userId,
    );
  }

  @Delete('deletar/:id')
  @EscritaDaPropriaConta()
  async deletarNotification(
    @Param('id') id: string,
    @Request() req: any,
  ): Promise<ResultadoDto> {
    return this.notificationService.deleteNotification(
      Number(id),
      req.user.userId,
    );
  }

  /** Avisos da Home ainda não lidos do próprio aluno (id da sessão). */
  @Get('avisos-da-home')
  @Roles(Role.USER)
  naoLidosDaHome(@Request() req: { user: { userId: number } }) {
    return this.avisosDaHome.naoLidos(req.user.userId);
  }

  /** A janela de novidades foi fechada: os avisos mostrados ficam lidos. */
  @Patch('avisos-da-home/lidos')
  @Roles(Role.USER)
  @HttpCode(204)
  @EscritaDaPropriaConta()
  @Throttle({ short: { limit: 30, ttl: 60000 } })
  async lerAvisosDaHome(
    @Request() req: { user: { userId: number } },
    @Body() dto: LerAvisosDaHomeDto,
  ): Promise<void> {
    await this.avisosDaHome.ler(req.user.userId, dto);
  }

  @Patch('ler/:id')
  @EscritaDaPropriaConta()
  async lerNotification(
    @Param('id') id: string,
    @Request() req: any,
  ): Promise<ResultadoDto> {
    return this.notificationService.markAsRead(Number(id), req.user.userId);
  }

  @Patch('ler-todas/:usuario_id')
  @EscritaDaPropriaConta()
  async lerTodasNotification(
    @Param('usuario_id') usuario_id: string,
    @Request() req: any,
  ): Promise<ResultadoDto> {
    return this.notificationService.markAllAsReadForActor(
      Number(usuario_id),
      req.user.userId,
    );
  }
}
