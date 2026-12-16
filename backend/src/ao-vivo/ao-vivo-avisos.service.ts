import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { erroParaLog } from '../common/utils/erro-log';
import {
  AvisosDaHomeService,
  PREFIXO_AVISO,
} from '../notification/avisos-da-home';
import { NotificationService } from '../notification/notification.service';
import type { Turma } from '../turma/entities/turma.entity';
import { alunosAtivos } from '../turma/tarefas/tarefas-progresso';
import { AoVivoMotor } from './ao-vivo-motor';

/**
 * Sino e janela de novidades dos alunos para a sala ao vivo: "sala aberta" ao
 * criar; quando a sala encerra, o aviso fica lido para todos. Falha aqui nunca
 * impede a sala.
 */
@Injectable()
export class AoVivoAvisosService {
  private readonly logger = new Logger(AoVivoAvisosService.name);

  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly notificacoes: NotificationService,
    private readonly avisos: AvisosDaHomeService,
    motor: AoVivoMotor,
  ) {
    motor.definirAoEncerrar((sala) => void this.salaEncerrada(sala.id));
  }

  async salaAberta(turma: Turma, salaId: string, titulo: string) {
    try {
      const alunos = await alunosAtivos(
        this.dataSource.manager,
        turma.id,
        turma.empresa_id,
      );
      if (!alunos.length) return;
      await this.notificacoes.notify(
        alunos.map((aluno) => ({
          usuarioId: aluno.id,
          type: 'turma' as const,
          title: 'Sala ao vivo aberta!',
          message: `O professor abriu uma sala: ${titulo}. Entre e jogue junto com a turma!`,
          link: '/inicio',
          groupKey: `${PREFIXO_AVISO.sala}${salaId}`,
          mode: 'once' as const,
        })),
      );
    } catch (error) {
      this.logger.warn(
        `Falha ao avisar a turma da sala ${salaId}: ${erroParaLog(error)}`,
      );
    }
  }

  async salaEncerrada(salaId: string) {
    try {
      await this.avisos.lerGrupo(`${PREFIXO_AVISO.sala}${salaId}`);
    } catch (error) {
      this.logger.warn(
        `Falha ao fechar o aviso da sala ${salaId}: ${erroParaLog(error)}`,
      );
    }
  }
}
