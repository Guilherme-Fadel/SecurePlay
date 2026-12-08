import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TurmaAcessoService } from '../../turma/turma-acesso.service';
import { ALUNOS_ATIVOS, relatorioBncc } from './bncc-relatorio';

/** Relatório por habilidade da BNCC de uma turma, no escopo de quem pede. */
@Injectable()
export class BnccTurmaService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly acesso: TurmaAcessoService,
  ) {}

  async daTurma(atorId: number, turmaId: number) {
    const ator = await this.acesso.carregarAtor(atorId);
    const turma = await this.acesso.assertPodeVerTurma(ator, turmaId);
    return {
      turma: { id: turma.id, nome: turma.nome },
      habilidades: await relatorioBncc(this.dataSource, {
        turmaIds: [turma.id],
        alunos: ALUNOS_ATIVOS,
      }),
    };
  }
}
