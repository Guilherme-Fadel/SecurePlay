import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ArcadeService } from '../arcade/arcade.service';
import { Role } from '../auth/roles.enum';
import { DashboardService } from '../dashboard/dashboard.service';
import { UsuarioStats } from '../usuario-stats/usuario-stats.entity';

/** Tempo máximo gasto aquecendo; depois disso a API abre de qualquer jeito. */
export const PRAZO_AQUECIMENTO_MS = 20_000;
/** A mesma leitura repetida deixa o código compilado, e não só carregado. */
const VOLTAS = 3;

/**
 * Faz, antes de a API abrir a porta, as leituras mais pesadas da home. Com 0,1 de CPU, a
 * primeira pessoa depois de cada deploy esperava segundos enquanto o Node compilava o
 * código e abria as conexões com o banco. O Render só troca de versão quando a nova
 * responde, então esse tempo não aparece para ninguém.
 *
 * Só leitura: usa um aluno que já tem estatísticas, e fica de fora o que grava ao ler
 * (conquistas e desafio do dia). Falha aqui nunca impede a API de subir.
 */
@Injectable()
export class AquecimentoService {
  private readonly logger = new Logger(AquecimentoService.name);

  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly dashboard: DashboardService,
    private readonly arcade: ArcadeService,
  ) {}

  async aquecer(prazoMs: number = PRAZO_AQUECIMENTO_MS): Promise<void> {
    const inicio = Date.now();
    let timer: NodeJS.Timeout | undefined;
    const prazo = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, prazoMs);
    });
    try {
      await Promise.race([this.leituras(inicio + prazoMs), prazo]);
      this.logger.log(`API aquecida em ${Date.now() - inicio} ms.`);
    } catch {
      this.logger.warn('Aquecimento da API não terminou; seguindo sem ele.');
    } finally {
      clearTimeout(timer);
    }
  }

  private async leituras(limite: number): Promise<void> {
    const aluno = await this.dataSource
      .getRepository(UsuarioStats)
      .createQueryBuilder('s')
      .innerJoin('s.usuario', 'u')
      .select('s.usuario_id', 'id')
      .where('u.active = true AND u.role = :papel', { papel: Role.USER })
      .orderBy('s.id', 'ASC')
      .limit(1)
      .getRawOne<{ id: number }>();
    if (!aluno) return;
    const id = Number(aluno.id);
    for (let i = 0; i < VOLTAS && Date.now() < limite; i++)
      // Juntas, como a home pede: também abre as conexões do pool.
      await Promise.allSettled([
        this.dashboard.getStats(id),
        this.dashboard.getJourney(id),
        this.dashboard.getWeeklyStreak(id),
        this.dashboard.getRanking(id, 'global'),
        this.arcade.listGames(id),
      ]);
  }
}
