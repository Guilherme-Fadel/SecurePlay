import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AdminAuditService } from '../admin/admin-audit.service';
import { Turma } from './entities/turma.entity';
import { TurmaAcessoService } from './turma-acesso.service';
import { JogosDaTurma, aplicarJogos } from './turma-jogos';

/**
 * Trava de nível dos jogos da turma (J8): professor vinculado, admin da escola e
 * plataforma (escopo de `assertPodeEditarJornada`; fora dele, 404). A faixa etária fica
 * no formulário da turma (gestão).
 */
@Injectable()
export class TurmaJogosService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly acesso: TurmaAcessoService,
    private readonly audit: AdminAuditService,
  ) {}

  definirNiveis(
    atorId: number,
    turmaId: number,
    mudanca: { nivel_jogos?: unknown; niveis_jogos?: unknown },
  ): Promise<JogosDaTurma> {
    return this.dataSource.transaction(async (manager) => {
      const ator = await this.acesso.carregarAtor(atorId, manager);
      const turma = await this.acesso.assertPodeEditarJornada(ator, turmaId, {
        manager,
        lock: true,
      });
      if (!turma.ativa) throw new ConflictException('Turma arquivada');
      const jogos = aplicarJogos(turma, {
        nivel_jogos: mudanca.nivel_jogos,
        niveis_jogos: mudanca.niveis_jogos,
      });
      await manager.getRepository(Turma).save(turma);
      await this.audit.registrar(
        {
          empresaId: turma.empresa_id,
          atorId: ator.id,
          acao: 'turma.niveis_jogos',
          alvoTipo: 'turma',
          alvoId: turma.id,
          detalhes: {
            nivel_jogos: jogos.nivel_jogos,
            niveis_jogos: jogos.niveis_jogos,
          },
        },
        manager,
      );
      return jogos;
    });
  }
}
