import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, MoreThan } from 'typeorm';
import { ResponsavelAluno } from './responsavel-aluno.entity';
import { ResponsavelRelatorioLink } from './responsavel-relatorio-link.entity';
import { FORMATO_TOKEN, LINK_INVALIDO, hashToken } from './responsaveis-regras';
import {
  AlunoDoResponsavel,
  carregarAluno,
  resumoDoPeriodo,
} from './responsaveis-dados';
import {
  certificadosValidos,
  jogosRecentes,
  progressoPorModulo,
  tarefasDoAluno,
  ultimasAulas,
} from './responsaveis-relatorio-dados';

const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Ações do responsável por token, sem login: confirmar (double opt-in),
 * descadastrar (um clique) e ler o relatório (R6). Token inexistente, usado,
 * vencido ou de quem se descadastrou recebe sempre o mesmo 404 genérico.
 */
@Injectable()
export class ResponsaveisPublicoService {
  constructor(@Inject('DATA_SOURCE') private readonly dataSource: DataSource) {}

  async confirmar(token: string) {
    if (!FORMATO_TOKEN.test(token ?? ''))
      throw new NotFoundException(LINK_INVALIDO);
    const agora = new Date();
    const alunoId = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(ResponsavelAluno);
      const linha = await repo.findOne({
        where: { confirmacao_token_hash: hashToken(token) },
        lock: { mode: 'pessimistic_write' },
      });
      if (
        !linha ||
        linha.status !== 'pendente' ||
        !linha.confirmacao_expira_em ||
        new Date(linha.confirmacao_expira_em) <= agora
      )
        throw new NotFoundException(LINK_INVALIDO);
      await repo.update(linha.id, {
        status: 'confirmado',
        confirmado_em: agora,
        confirmacao_token_hash: null,
        confirmacao_expira_em: null,
      });
      return linha.aluno_id;
    });
    const aluno = await carregarAluno(this.dataSource.manager, alunoId);
    return { sucesso: true, primeiro_nome: aluno?.primeiro_nome ?? null };
  }

  /** Um clique, sem login. Repetir o clique continua dando certo. */
  async descadastrar(token: string) {
    if (!FORMATO_TOKEN.test(token ?? ''))
      throw new NotFoundException(LINK_INVALIDO);
    const agora = new Date();
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(ResponsavelAluno);
      const linha = await repo.findOne({
        where: { descadastro_token_hash: hashToken(token) },
        lock: { mode: 'pessimistic_write' },
      });
      if (!linha) throw new NotFoundException(LINK_INVALIDO);
      if (linha.status === 'descadastrado') return;
      await repo.update(linha.id, {
        status: 'descadastrado',
        descadastrado_em: agora,
        confirmacao_token_hash: null,
        confirmacao_expira_em: null,
      });
      await manager
        .getRepository(ResponsavelRelatorioLink)
        .delete({ responsavel_id: linha.id });
    });
    return { sucesso: true };
  }

  async relatorio(token: string) {
    if (!FORMATO_TOKEN.test(token ?? ''))
      throw new NotFoundException(LINK_INVALIDO);
    const agora = new Date();
    const manager = this.dataSource.manager;
    const link = await manager.getRepository(ResponsavelRelatorioLink).findOne({
      where: { token_hash: hashToken(token), expira_em: MoreThan(agora) },
    });
    if (!link) throw new NotFoundException(LINK_INVALIDO);
    if (link.responsavel_id !== null) {
      const responsavel = await manager
        .getRepository(ResponsavelAluno)
        .findOne({ where: { id: link.responsavel_id } });
      if (
        !responsavel ||
        responsavel.status !== 'confirmado' ||
        responsavel.aluno_id !== link.aluno_id
      )
        throw new NotFoundException(LINK_INVALIDO);
    }
    const aluno = await carregarAluno(manager, link.aluno_id);
    if (!aluno) throw new NotFoundException(LINK_INVALIDO);
    return this.montarRelatorio(aluno, link, agora);
  }

  private async montarRelatorio(
    aluno: AlunoDoResponsavel,
    link: ResponsavelRelatorioLink,
    agora: Date,
  ) {
    const manager = this.dataSource.manager;
    const [semana, modulos, aulas, jogos, tarefas, certificados] =
      await Promise.all([
        resumoDoPeriodo(
          manager,
          aluno,
          { inicio: new Date(agora.getTime() - 7 * DIA_MS), fim: agora },
          agora,
        ),
        progressoPorModulo(manager, aluno),
        ultimasAulas(manager, aluno.id),
        jogosRecentes(manager, aluno.id, agora),
        tarefasDoAluno(manager, aluno, agora),
        certificadosValidos(manager, aluno.id),
      ]);
    return {
      aluno: {
        primeiro_nome: aluno.primeiro_nome,
        escola: aluno.escola,
        turma: aluno.turma?.nome ?? null,
      },
      previa_da_gestao: link.origem === 'gestao',
      gerado_em: agora.toISOString(),
      expira_em: new Date(link.expira_em).toISOString(),
      ultimos_7_dias: {
        aulas_concluidas: semana.aulas_concluidas,
        jogos_jogados: semana.jogos_jogados,
        xp_ganho: semana.xp_ganho,
      },
      modulos,
      ultimas_aulas: aulas,
      jogos,
      tarefas,
      certificados,
    };
  }
}
