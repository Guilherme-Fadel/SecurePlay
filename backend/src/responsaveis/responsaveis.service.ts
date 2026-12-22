import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { Usuario } from '../usuario/usuario.entity';
import { TurmaAcessoService } from '../turma/turma-acesso.service';
import {
  Escopo,
  ResponsavelParaEditar,
  alunoNoEscopo,
  naLista,
} from './responsaveis-visao';
import { AdminAuditService } from '../admin/admin-audit.service';
import { duplicado } from '../turma/turma-validacao';
import { ResponsavelAluno } from './responsavel-aluno.entity';
import { ResponsavelRelatorioLink } from './responsavel-relatorio-link.entity';
import {
  CADASTROS_POR_DIA,
  MAX_RESPONSAVEIS,
  REENVIOS_POR_DIA,
  RESPONSAVEL_NAO_ENCONTRADO,
  expiraRelatorio,
  gerarToken,
  hashToken,
  normalizarEmail,
  novoResponsavel,
} from './responsaveis-regras';
import { carregarAluno } from './responsaveis-dados';
import {
  ResponsaveisEnvioService,
  ResultadoEnvio,
} from './responsaveis-envio.service';

const EMAIL_INVALIDO = 'Informe um e-mail válido.';

/**
 * Responsáveis do aluno na gestão (P8): professor da turma, admin da escola da
 * turma e plataforma, sempre por turma + aluno da turma; fora do escopo é 404. O
 * e-mail completo só sai em `obter` (edição); a lista mostra mascarado. Nada daqui
 * é exposto ao aluno.
 */
@Injectable()
export class ResponsaveisService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly acesso: TurmaAcessoService,
    private readonly auditoria: AdminAuditService,
    private readonly envio: ResponsaveisEnvioService,
  ) {}

  private escopo(
    atorId: number,
    turmaId: number,
    alunoId: number,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<Escopo> {
    return alunoNoEscopo(manager, this.acesso, { atorId, turmaId, alunoId });
  }

  private async doAluno(
    manager: EntityManager,
    alunoId: number,
    id: number,
    lock = false,
  ): Promise<ResponsavelAluno> {
    const linha = await manager.getRepository(ResponsavelAluno).findOne({
      where: { id, aluno_id: alunoId },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!linha) throw new NotFoundException(RESPONSAVEL_NAO_ENCONTRADO);
    return linha;
  }

  private async auditar(
    manager: EntityManager | undefined,
    escopo: Escopo,
    acao: string,
    responsavelId: number | null,
  ) {
    // Só ids: o e-mail do responsável não entra na auditoria.
    await this.auditoria.registrar(
      {
        empresaId: escopo.turma.empresa_id,
        atorId: escopo.ator.id,
        acao,
        alvoTipo: 'aluno',
        alvoId: escopo.aluno.id,
        detalhes: {
          turma_id: escopo.turma.id,
          ...(responsavelId ? { responsavel_id: responsavelId } : {}),
        },
      },
      manager,
    );
  }

  // ---- Gestão ----

  async listar(atorId: number, turmaId: number, alunoId: number) {
    await this.escopo(atorId, turmaId, alunoId);
    const agora = new Date();
    const linhas = await this.dataSource
      .getRepository(ResponsavelAluno)
      .find({ where: { aluno_id: alunoId }, order: { id: 'ASC' } });
    return {
      maximo: MAX_RESPONSAVEIS,
      itens: linhas.map((linha) => naLista(linha, agora)),
    };
  }

  async obter(
    atorId: number,
    turmaId: number,
    alunoId: number,
    id: number,
  ): Promise<ResponsavelParaEditar> {
    await this.escopo(atorId, turmaId, alunoId);
    const linha = await this.doAluno(this.dataSource.manager, alunoId, id);
    return { ...naLista(linha, new Date()), email: linha.email };
  }

  async adicionar(
    atorId: number,
    turmaId: number,
    alunoId: number,
    emailInformado: string,
  ) {
    const email = normalizarEmail(emailInformado);
    if (!email) throw new BadRequestException(EMAIL_INVALIDO);
    const escopo = await this.escopo(atorId, turmaId, alunoId);
    await this.envio.contarNoDia(
      'cadastro',
      alunoId,
      CADASTROS_POR_DIA,
      'Muitos cadastros de responsável para este aluno hoje. Tente amanhã.',
    );
    const criado = await this.dataSource
      .transaction(async (manager) => {
        // Trava a conta do aluno: dois cadastros ao mesmo tempo não passam de 2.
        await manager.getRepository(Usuario).findOne({
          where: { id: alunoId },
          lock: { mode: 'pessimistic_write' },
        });
        const repo = manager.getRepository(ResponsavelAluno);
        const atuais = await repo.find({ where: { aluno_id: alunoId } });
        if (atuais.some((linha) => linha.email === email))
          throw new ConflictException(
            'Este e-mail já está cadastrado para este aluno.',
          );
        if (atuais.length >= MAX_RESPONSAVEIS)
          throw new ConflictException(
            `Cada aluno pode ter até ${MAX_RESPONSAVEIS} responsáveis. Remova um para cadastrar outro.`,
          );
        const linha = await repo.save(
          repo.create(
            novoResponsavel({
              alunoId,
              empresaId: escopo.turma.empresa_id,
              email,
              criadoPor: escopo.ator.id,
            }),
          ),
        );
        await this.auditar(
          manager,
          escopo,
          'turma.responsavel_adicionado',
          linha.id,
        );
        return linha;
      })
      .catch((error: unknown) => {
        if (duplicado(error))
          throw new ConflictException(
            'Este e-mail já está cadastrado para este aluno.',
          );
        throw error;
      });
    return this.depoisDoEnvio(criado.id, alunoId);
  }

  async editar(
    atorId: number,
    turmaId: number,
    alunoId: number,
    id: number,
    emailInformado: string,
  ) {
    const email = normalizarEmail(emailInformado);
    if (!email) throw new BadRequestException(EMAIL_INVALIDO);
    const escopo = await this.escopo(atorId, turmaId, alunoId);
    const atual = await this.doAluno(this.dataSource.manager, alunoId, id);
    if (atual.email === email) return this.depoisDoEnvio(id, alunoId, null);
    await this.envio.contarNoDia(
      'cadastro',
      alunoId,
      CADASTROS_POR_DIA,
      'Muitos cadastros de responsável para este aluno hoje. Tente amanhã.',
    );
    await this.dataSource
      .transaction(async (manager) => {
        const linha = await this.doAluno(manager, alunoId, id, true);
        const novo = novoResponsavel({
          alunoId,
          empresaId: linha.empresa_id,
          email,
          criadoPor: escopo.ator.id,
        });
        // Outro endereço é outra pessoa: volta a pendente, com tokens novos.
        await manager.getRepository(ResponsavelAluno).update(linha.id, {
          email,
          status: 'pendente',
          confirmacao_token_hash: null,
          confirmacao_expira_em: null,
          confirmacao_enviada_em: null,
          confirmado_em: null,
          descadastro_chave: novo.descadastro_chave,
          descadastro_token_hash: novo.descadastro_token_hash,
          descadastrado_em: null,
          ultimo_resumo_semana: null,
          ultimo_resumo_em: null,
        });
        await manager
          .getRepository(ResponsavelRelatorioLink)
          .delete({ responsavel_id: linha.id });
        await this.auditar(
          manager,
          escopo,
          'turma.responsavel_alterado',
          linha.id,
        );
      })
      .catch((error: unknown) => {
        if (duplicado(error))
          throw new ConflictException(
            'Este e-mail já está cadastrado para este aluno.',
          );
        throw error;
      });
    return this.depoisDoEnvio(id, alunoId);
  }

  async remover(atorId: number, turmaId: number, alunoId: number, id: number) {
    const escopo = await this.escopo(atorId, turmaId, alunoId);
    await this.dataSource.transaction(async (manager) => {
      const linha = await this.doAluno(manager, alunoId, id, true);
      await manager
        .getRepository(ResponsavelRelatorioLink)
        .delete({ responsavel_id: linha.id });
      await manager.getRepository(ResponsavelAluno).delete({ id: linha.id });
      await this.auditar(
        manager,
        escopo,
        'turma.responsavel_removido',
        linha.id,
      );
    });
    return { sucesso: true };
  }

  async reenviar(atorId: number, turmaId: number, alunoId: number, id: number) {
    const escopo = await this.escopo(atorId, turmaId, alunoId);
    const linha = await this.doAluno(this.dataSource.manager, alunoId, id);
    if (linha.status !== 'pendente')
      throw new ConflictException(
        'Só dá para reenviar a confirmação de quem ainda não confirmou.',
      );
    await this.envio.contarNoDia(
      'reenvio',
      alunoId,
      REENVIOS_POR_DIA,
      `Limite de ${REENVIOS_POR_DIA} reenvios por dia para este aluno. Tente amanhã.`,
    );
    // O link anterior deixa de valer; o novo sai agora ou na fila.
    await this.dataSource.getRepository(ResponsavelAluno).update(
      { id: linha.id, status: 'pendente' },
      {
        confirmacao_token_hash: null,
        confirmacao_expira_em: null,
        confirmacao_enviada_em: null,
      },
    );
    await this.auditar(
      undefined,
      escopo,
      'turma.responsavel_confirmacao_reenviada',
      linha.id,
    );
    return this.depoisDoEnvio(linha.id, alunoId);
  }

  /** Link novo do relatório para a gestão conferir agora (vale 1 hora). */
  async gerarRelatorio(atorId: number, turmaId: number, alunoId: number) {
    const escopo = await this.escopo(atorId, turmaId, alunoId);
    if (!(await carregarAluno(this.dataSource.manager, alunoId)))
      throw new ConflictException(
        'A conta do aluno está inativa: não há relatório para mostrar.',
      );
    const agora = new Date();
    const token = gerarToken();
    const expira = expiraRelatorio('gestao', agora);
    await this.dataSource.getRepository(ResponsavelRelatorioLink).save({
      aluno_id: alunoId,
      responsavel_id: null,
      token_hash: hashToken(token),
      origem: 'gestao' as const,
      criado_por: escopo.ator.id,
      expira_em: expira,
    });
    await this.auditar(
      undefined,
      escopo,
      'turma.responsavel_relatorio_gerado',
      null,
    );
    return {
      caminho: `/responsavel/relatorio/${token}`,
      expira_em: expira.toISOString(),
    };
  }

  /** Envia (ou põe na fila) e devolve a linha como a lista mostra. */
  private async depoisDoEnvio(
    id: number,
    alunoId: number,
    envio: ResultadoEnvio | null | undefined = undefined,
  ) {
    const resultado =
      envio === undefined
        ? await this.envio.enviarConfirmacao(id).catch(() => 'falhou' as const)
        : envio;
    const linha = await this.doAluno(this.dataSource.manager, alunoId, id);
    return {
      responsavel: naLista(linha, new Date()),
      envio:
        resultado === null
          ? 'sem_mudanca'
          : resultado === 'enviada'
            ? 'enviada'
            : 'na_fila',
    };
  }
}
