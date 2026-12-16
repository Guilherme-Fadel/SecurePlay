import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.molule';
import { RedisModule } from '../redis/redis.module';
import { TurmaModule } from '../turma/turma.module';
import { NotificationModule } from '../notification/notification.module';
import {
  AoVivoController,
  MinhaSalaAoVivoController,
} from './ao-vivo.controller';
import { AoVivoGateway } from './ao-vivo.gateway';
import { AoVivoRegistroService } from './ao-vivo-registro.service';
import { AoVivoService } from './ao-vivo.service';
import { AoVivoAvisosService } from './ao-vivo-avisos.service';
import { AoVivoAlunoService } from './ao-vivo-aluno.service';
import { AoVivoMotor } from './ao-vivo-motor';
import { RedisSalaAoVivoStore, SalaAoVivoStore } from './ao-vivo.store';

/** Modo ao vivo em sala (J5): sala no Redis, eventos no Socket.IO, resultado no MySQL. */
@Module({
  imports: [DatabaseModule, RedisModule, TurmaModule, NotificationModule],
  controllers: [AoVivoController, MinhaSalaAoVivoController],
  providers: [
    { provide: SalaAoVivoStore, useClass: RedisSalaAoVivoStore },
    AoVivoRegistroService,
    AoVivoMotor,
    AoVivoService,
    AoVivoAvisosService,
    AoVivoAlunoService,
    AoVivoGateway,
  ],
})
export class AoVivoModule {}
