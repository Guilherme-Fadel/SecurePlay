import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { createHash, randomBytes } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { Role } from '../auth/roles.enum';
import { AdminAuditService } from '../admin/admin-audit.service';
import { Empresa } from '../empresa/empresa.entity';
import { Usuario } from '../usuario/usuario.entity';
import { IDADE_CONSENTIMENTO, idadeEm } from '../common/legal/termos';
import { ensurePendingRankingSeasonsClosed } from '../dashboard/ranking-history';
import { TurmaAcessoService } from './turma-acesso.service';
import { senhaInutilizavel } from '../auth/senha-inutilizavel';
import { Turma } from './entities/turma.entity';
import { TurmaAluno } from './entities/turma-aluno.entity';
import { duplicado } from './turma-validacao';
import {
  avisarResponsaveisCadastrados,
  criarResponsaveisDaPlanilha,
} from '../responsaveis/responsaveis-planilha';
import {
  LinhaPlanilha,
  assinaturaDaPrevia,
  lerPlanilha,
  marcarDuplicadas,
  marcarExistentesNaEscola,
} from './importacao-alunos';
import { mascararLinhas } from '../responsaveis/responsaveis-planilha';

/** Mesma validade da folha de convites da turma. */
const PRIMEIRO_ACESSO_DIAS = 14;
const TURMA_MUDOU =
  'A turma ou a planilha mudou desde a prévia. Gere a prévia de novo antes de confirmar.';

export interface AcessoImportado {
  id: number;
  nome: string;
  apelido: string | null;
  login_code: string;
  token: string;
  expira_em: string;
}

type Contexto = {
  manager: EntityManager;
  atorId: number;
  turmaId: number;
  lock?: boolean;
};

type Credencial = { senha: string; token: string; codigo: string };

const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

/** 64 bits aleatórios no formato aceito pelo login (`SP-` + 16 hexadecimais). */
const novoCodigo = () => `SP-${randomBytes(8).toString('hex').toUpperCase()}`;

const validasDe = (linhas: LinhaPlanilha[]) =>
  linhas.filter((linha) => linha.situacao === 'valida');

/**
 * Importação de alunos por planilha para uma turma. O escopo é o da jornada da turma
 * (`TurmaAcessoService`): plataforma, admin da escola da turma e professor vinculado;
 * a empresa sempre vem da turma. Cada conta nasce sem e-mail, com código de acesso
 * (`SP-…`) e um link de uso único para o aluno criar a senha, o mesmo da redefinição
 * de acesso pelo professor (`/recuperar-acesso`).
 */
@Injectable()
export class ImportacaoAlunosService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly acesso: TurmaAcessoService,
    private readonly audit: AdminAuditService,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  private async validarTurma(manager: EntityManager, turma: Turma) {
    if (!turma.ativa)
      throw new ConflictException(
        'Turma arquivada: reative para importar alunos',
      );
    const empresa = await manager
      .getRepository(Empresa)
      .findOne({ where: { id: turma.empresa_id } });
    if (!empresa || empresa.system_key === 'free_trial')
      throw new BadRequestException(
        'A empresa do teste gratuito não aceita importação de alunos',
      );
  }

  /**
   * Com `travar`, a leitura é travada (FOR UPDATE; o TiDB não aceita FOR SHARE): lê o último commit,
   * não o snapshot da transação, então vê os alunos que outra confirmação acabou de criar.
   */
  private async nomesNaTurma(
    manager: EntityManager,
    turmaId: number,
    travar = false,
  ) {
    const consulta = manager
      .getRepository(TurmaAluno)
      .createQueryBuilder('ta')
      .innerJoin(Usuario, 'u', 'u.id = ta.usuario_id')
      .select('u.name', 'name')
      .where('ta.turma_id = :turmaId', { turmaId })
      .andWhere('u.anonimizado_em IS NULL');
    if (travar) consulta.setLock('pessimistic_write');
    const linhas = await consulta.getRawMany<{ name: string }>();
    return linhas.map((linha) => linha.name);
  }

  /**
   * Nomes dos alunos (contas ativas ou não, sem anonimizados) da mesma escola da turma.
   * A empresa vem sempre da turma, então nunca há nomes de outra escola; só serve ao
   * aviso da prévia e o nome em si não volta ao cliente.
   */
  private async nomesNaEscola(manager: EntityManager, empresaId: number) {
    const linhas = await manager
      .getRepository(Usuario)
      .createQueryBuilder('u')
      .select('u.name', 'name')
      .where('u.empresa_id = :empresaId', { empresaId })
      .andWhere('u.role = :role', { role: Role.USER })
      .andWhere('u.anonimizado_em IS NULL')
      .getRawMany<{ name: string }>();
    return linhas.map((linha) => linha.name);
  }

  /**
   * Primeira instrução da transação: trava a linha da turma (FOR UPDATE). Em REPEATABLE
   * READ o snapshot nasce na primeira leitura comum; travando antes de qualquer outra
   * leitura, confirmações concorrentes da mesma turma ficam em fila e a segunda só segue
   * depois do commit da primeira.
   */
  private async travarTurma(manager: EntityManager, turmaId: number) {
    await manager.getRepository(Turma).findOne({
      where: { id: turmaId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  /** Escopo primeiro (fora dele = 404), depois o arquivo e a duplicidade na turma. */
  private async avaliar(contexto: Contexto, arquivo: string) {
    const { manager, atorId, turmaId, lock } = contexto;
    const ator = await this.acesso.carregarAtor(atorId, manager);
    const turma = await this.acesso.assertPodeEditarJornada(ator, turmaId, {
      manager,
      lock,
    });
    await this.validarTurma(manager, turma);
    const linhas = marcarDuplicadas(
      lerPlanilha(arquivo),
      await this.nomesNaTurma(manager, turma.id, lock),
    );
    return { turma, linhas };
  }

  async previa(atorId: number, turmaId: number, arquivo: string) {
    const manager = this.dataSource.manager;
    const avaliacao = await this.avaliar({ manager, atorId, turmaId }, arquivo);
    const { turma } = avaliacao;
    const linhas = marcarExistentesNaEscola(
      avaliacao.linhas,
      await this.nomesNaEscola(manager, turma.empresa_id),
    );
    const contar = (situacao: LinhaPlanilha['situacao']) =>
      linhas.filter((linha) => linha.situacao === situacao).length;
    return {
      turma: { id: turma.id, nome: turma.nome },
      total: linhas.length,
      validas: contar('valida'),
      invalidas: contar('invalida'),
      duplicadas: contar('duplicada'),
      ja_na_escola: linhas.filter((linha) => linha.avisos?.length).length,
      assinatura: assinaturaDaPrevia(turma.id, linhas),
      linhas: mascararLinhas(linhas),
    };
  }

  /**
   * Cria as linhas válidas da prévia em uma transação, com a turma travada antes de
   * qualquer leitura e os nomes da turma lidos com trava. Reenvio ou duplo clique
   * encontram os nomes já na turma: a assinatura muda e nada é criado.
   */
  async confirmar(
    atorId: number,
    turmaId: number,
    arquivo: string,
    assinatura: string,
  ) {
    // Fora da transação: valida escopo e arquivo e prepara as credenciais.
    const { linhas } = await this.avaliar(
      { manager: this.dataSource.manager, atorId, turmaId },
      arquivo,
    );
    if (assinaturaDaPrevia(turmaId, linhas) !== assinatura)
      throw new ConflictException(TURMA_MUDOU);
    const credenciais = this.credenciais(validasDe(linhas).length);
    await ensurePendingRankingSeasonsClosed(this.dataSource);
    const resultado = await this.dataSource
      .transaction(async (manager) => {
        await this.travarTurma(manager, turmaId);
        const atual = await this.avaliar(
          { manager, atorId, turmaId, lock: true },
          arquivo,
        );
        const validas = validasDe(atual.linhas);
        if (assinaturaDaPrevia(atual.turma.id, atual.linhas) !== assinatura)
          throw new ConflictException(TURMA_MUDOU);
        if (!validas.length)
          throw new ConflictException('Nenhum aluno novo para criar.');
        const acessos = await this.criarContas(
          manager,
          atual.turma,
          validas,
          credenciais,
        );
        const responsaveis = await criarResponsaveisDaPlanilha(manager, {
          atorId,
          empresaId: atual.turma.empresa_id,
          emails: validas.map((linha) => linha.email_responsavel),
          alunoIds: acessos.map((acesso) => acesso.id),
        });
        await this.audit.registrar(
          {
            empresaId: atual.turma.empresa_id,
            atorId,
            acao: 'turma.alunos_importados',
            alvoTipo: 'turma',
            alvoId: atual.turma.id,
            // Só ids e contagens: nomes de alunos não entram na auditoria.
            detalhes: {
              usuario_ids: acessos.map((acesso) => acesso.id),
              criados: acessos.length,
              ignoradas: atual.linhas.length - validas.length,
              responsaveis: responsaveis.length,
            },
          },
          manager,
        );
        return {
          turma: { id: atual.turma.id, nome: atual.turma.nome },
          criados: acessos.length,
          ignoradas: atual.linhas.length - validas.length,
          // Só a contagem: o e-mail do responsável não volta na folha de acesso.
          responsaveis: responsaveis.length,
          acessos,
          responsavelIds: responsaveis,
        };
      })
      .catch((error: unknown) => {
        // Colisão improvável de código de acesso: nada foi gravado, basta repetir.
        if (duplicado(error))
          throw new ConflictException(
            'Não foi possível gerar os códigos de acesso. Tente de novo.',
          );
        throw error;
      });
    const { responsavelIds, ...resposta } = resultado;
    avisarResponsaveisCadastrados(this.events, responsavelIds);
    return resposta;
  }

  /**
   * Sem bcrypt por conta (300 hashes travavam o threadpool do libuv): a senha guardada
   * é um valor que não é hash bcrypt, que o login recusa com qualquer senha. Só o link
   * de primeiro acesso abre a conta.
   */
  private credenciais(total: number): Credencial[] {
    return Array.from({ length: total }, () => ({
      senha: senhaInutilizavel(),
      token: randomBytes(32).toString('base64url'),
      codigo: novoCodigo(),
    }));
  }

  private async criarContas(
    manager: EntityManager,
    turma: Turma,
    validas: LinhaPlanilha[],
    credenciais: Credencial[],
  ): Promise<AcessoImportado[]> {
    const expira = new Date(Date.now() + PRIMEIRO_ACESSO_DIAS * 86400000);
    const usuarios = manager.getRepository(Usuario);
    const contas = await usuarios.save(
      validas.map((linha, indice) =>
        usuarios.create({
          name: linha.nome,
          email: null,
          username: null,
          phone: null,
          login_code: credenciais[indice].codigo,
          password: credenciais[indice].senha,
          password_reset_token_hash: hashToken(credenciais[indice].token),
          password_reset_expires_at: expira,
          birth_date: linha.data_nascimento,
          // Sem nascimento presume-se menor: a escola registra o consentimento depois.
          consentimento_status:
            (idadeEm(linha.data_nascimento) ?? 0) < IDADE_CONSENTIMENTO
              ? 'pendente'
              : 'nao_exigido',
          // Apelido vindo da gestão vale como aprovado, como na edição pelo admin.
          nickname: linha.apelido,
          nickname_request_status: 'none',
          nickname_onboarding_pending: !linha.apelido,
          empresa_id: turma.empresa_id,
          role: Role.USER,
          active: true,
        }),
      ),
      { chunk: 50 },
    );
    const entrada = new Date();
    await manager.getRepository(TurmaAluno).insert(
      contas.map((conta) => ({
        usuario_id: conta.id,
        turma_id: turma.id,
        entrou_em: entrada,
      })),
    );
    return contas.map((conta, indice) => ({
      id: conta.id,
      nome: conta.name,
      apelido: conta.nickname,
      login_code: credenciais[indice].codigo,
      token: credenciais[indice].token,
      expira_em: expira.toISOString(),
    }));
  }
}
