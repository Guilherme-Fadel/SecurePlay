import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { Usuario } from '../usuario/usuario.entity';

const ALLOW_EXPIRED_TRIAL = 'allow_expired_trial';
export const AllowExpiredTrial = () => SetMetadata(ALLOW_EXPIRED_TRIAL, true);

@Injectable()
export class TrialAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      this.reflector.getAllAndOverride<boolean>(ALLOW_EXPIRED_TRIAL, [
        context.getHandler(),
        context.getClass(),
      ])
    )
      return true;
    const request = context.switchToHttp().getRequest<{
      user?: { userId?: number; trialEndsAt?: Date | string | null };
    }>();
    const userId = request.user?.userId;
    if (!userId) return true;
    // O JwtStrategy acabou de carregar a conta; só consulta o banco se ele não informou.
    let fim = request.user?.trialEndsAt;
    if (fim === undefined) {
      const user = await this.dataSource.getRepository(Usuario).findOne({
        select: { id: true, trial_ends_at: true },
        where: { id: userId },
      });
      if (!user) throw new ForbiddenException('Conta indisponível');
      fim = user.trial_ends_at;
    }
    if (fim && new Date(fim) <= new Date()) {
      throw new ForbiddenException('Seu teste gratuito terminou');
    }
    return true;
  }
}
