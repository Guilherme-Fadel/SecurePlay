import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { Role } from '../../auth/roles.enum';
import { ehDaPlataforma } from '../../auth/permissoes';
import { ACCOUNT_CHANGED_EVENT } from '../../auth/session';
import { CONSENTIMENTO_STATUS } from '../../common/legal/termos';
import { Usuario } from '../../usuario/usuario.entity';
import { AdminAuditEvent } from '../entities/admin-audit-event.entity';

/** Quem pede: empresaId nulo = administrador da plataforma (qualquer instituição). */
export interface LgpdAtor {
  atorId: number;
  empresaId: number | null;
}

const LIMITE_LINHAS_POR_TABELA = 5000;
const NOME_ANONIMO = 'Conta anonimizada';
const COLUNA_SENSIVEL = /(hash|token|secret|password|recovery)/i;

/** Campos pessoais que saem na exportação da conta; segredos e hashes ficam de fora. */
const CAMPOS_DA_CONTA = [
  'id',
  'name',
  'nickname',
  'username',
  'email',
  'phone',
  'birth_date',
  'role',
  'empresa_id',
  'level',
  'active',
  'email_verified_at',
  'termos_versao',
  'termos_aceitos_em',
  'consentimento_status',
  'consentimento_origem',
  'consentimento_registrado_em',
  'consentimento_observacao',
  'mfa_enabled_at',
  'last_login_at',
  'last_seen_at',
  'anonimizado_em',
] as const;

@Injectable()
export class LgpdService {
  constructor(
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /** Empresa do administrador da instituição (nulo para a plataforma). */
  async empresaDoAdministrador(userId: number): Promise<number> {
    const usuario = await this.dataSource
      .getRepository(Usuario)
      .findOne({ where: { id: userId } });
    if (!usuario?.empresa_id)
      throw new NotFoundException(
        'Empresa não encontrada para este administrador',
      );
    return usuario.empresa_id;
  }

  private async carregarAlvo(
    manager: EntityManager,
    ator: LgpdAtor,
    usuarioId: number,
    lock = false,
  ): Promise<Usuario> {
    const alvo = await manager.findOne(Usuario, {
      where: ator.empresaId
        ? { id: usuarioId, empresa_id: ator.empresaId }
        : { id: usuarioId },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!alvo) throw new NotFoundException('Usuário não encontrado');
    if (ehDaPlataforma(alvo.role))
      throw new BadRequestException(
        'Contas da plataforma não são tratadas aqui',
      );
    return alvo;
  }

  private auditar(
    manager: EntityManager,
    ator: LgpdAtor,
    alvo: Usuario,
    acao: string,
    detalhes: Record<string, unknown>,
  ) {
    return manager.save(AdminAuditEvent, {
      empresa_id: alvo.empresa_id,
      ator_id: ator.atorId,
      acao,
      alvo_tipo: 'usuario',
      alvo_id: alvo.id,
      detalhes,
    });
  }

  /** Tabelas com coluna `usuario_id`, descobertas no schema para não esquecer nenhuma. */
  private async tabelasDoUsuario(manager: EntityManager): Promise<string[]> {
    const linhas: { t: string }[] = await manager.query(
      `SELECT DISTINCT table_name AS t FROM information_schema.columns
       WHERE table_schema = DATABASE() AND column_name = 'usuario_id'
       ORDER BY table_name`,
    );
    return linhas.map((l) => l.t).filter((t) => /^[a-z0-9_]+$/i.test(t));
  }

  /** Situação de privacidade da conta para a tela de gestão (sem dados pessoais extras). */
  async resumoPrivacidade(ator: LgpdAtor, usuarioId: number) {
    const alvo = await this.carregarAlvo(
      this.dataSource.manager,
      ator,
      usuarioId,
    );
    return {
      role: alvo.role,
      termos_versao: alvo.termos_versao,
      termos_aceitos_em: alvo.termos_aceitos_em,
      consentimento_status: alvo.consentimento_status,
      consentimento_origem: alvo.consentimento_origem,
      consentimento_registrado_em: alvo.consentimento_registrado_em,
      consentimento_observacao: alvo.consentimento_observacao,
      anonimizado_em: alvo.anonimizado_em,
    };
  }

  /** Cópia dos dados pessoais da conta (direito de acesso, LGPD art. 18, II e V). */
  async exportarDados(ator: LgpdAtor, usuarioId: number) {
    return this.dataSource.transaction(async (manager) => {
      const alvo = await this.carregarAlvo(manager, ator, usuarioId);
      const conta: Record<string, unknown> = {};
      for (const campo of CAMPOS_DA_CONTA) conta[campo] = alvo[campo];

      const registros: Record<string, unknown[]> = {};
      const truncadas: string[] = [];
      for (const tabela of await this.tabelasDoUsuario(manager)) {
        const linhas: Record<string, unknown>[] = await manager.query(
          `SELECT * FROM \`${tabela}\` WHERE usuario_id = ? LIMIT ?`,
          [usuarioId, LIMITE_LINHAS_POR_TABELA + 1],
        );
        if (!linhas.length) continue;
        if (linhas.length > LIMITE_LINHAS_POR_TABELA) {
          linhas.pop();
          truncadas.push(tabela);
        }
        registros[tabela] = linhas.map((linha) =>
          Object.fromEntries(
            Object.entries(linha).filter(
              ([coluna]) => !COLUNA_SENSIVEL.test(coluna),
            ),
          ),
        );
      }
      await this.auditar(manager, ator, alvo, 'lgpd.dados_exportados', {
        tabelas: Object.keys(registros),
      });
      return {
        gerado_em: new Date().toISOString(),
        base: 'LGPD art. 18, II e V',
        conta,
        registros,
        ...(truncadas.length ? { tabelas_truncadas: truncadas } : {}),
      };
    });
  }

  /** Remove os dados pessoais e encerra o acesso (usado pelo pedido e pela retenção). */
  async aplicarAnonimizacao(manager: EntityManager, alvo: Usuario) {
    const emailAnterior = alvo.email;
    await manager.update(Usuario, alvo.id, {
      name: NOME_ANONIMO,
      nickname: null,
      nickname_pending: null,
      nickname_request_status: 'none',
      nickname_onboarding_pending: false,
      profile_image_key: null,
      username: null,
      email: null,
      phone: null,
      login_code: null,
      birth_date: null,
      active: false,
      password: await bcrypt.hash(randomBytes(32).toString('base64url'), 10),
      password_change_required: false,
      email_verification_token_hash: null,
      password_setup_token_hash: null,
      password_reset_token_hash: null,
      mfa_secret_encrypted: null,
      mfa_enabled_at: null,
      mfa_recovery_codes: null,
      session_version: (alvo.session_version ?? 0) + 1,
      anonimizado_em: new Date(),
    });
    if (emailAnterior)
      await manager.query('DELETE FROM pending_registration WHERE email = ?', [
        emailAnterior,
      ]);
    await manager.query('DELETE FROM notification WHERE usuario_id = ?', [
      alvo.id,
    ]);
    // O certificado guarda o nome real como retrato da emissão: sai junto.
    await manager.query('DELETE FROM certificado WHERE usuario_id = ?', [
      alvo.id,
    ]);
    // E-mails dos responsáveis e links do relatório do aluno saem junto.
    await manager.query(
      'DELETE FROM responsavel_relatorio_link WHERE aluno_id = ?',
      [alvo.id],
    );
    await manager.query('DELETE FROM responsavel_aluno WHERE aluno_id = ?', [
      alvo.id,
    ]);
    // Professor ou direção: a preferência dos relatórios por e-mail (R7) sai junto.
    await manager.query(
      'DELETE FROM relatorio_email_preferencia WHERE usuario_id = ?',
      [alvo.id],
    );
    // Modo ao vivo: o apelido guardado no resultado da sala vira o nome anônimo.
    await manager.query(
      'UPDATE sala_ao_vivo_resultado SET apelido = ? WHERE usuario_id = ?',
      [NOME_ANONIMO, alvo.id],
    );
    // Preferências de acessibilidade (P10) saem junto.
    await manager.query(
      'DELETE FROM usuario_preferencia_acessibilidade WHERE usuario_id = ?',
      [alvo.id],
    );
    // Login pela escola (A8): o vínculo com o Google (sub e e-mail) sai junto.
    await manager.query(
      'DELETE FROM usuario_login_externo WHERE usuario_id = ?',
      [alvo.id],
    );
    await manager.query(
      'UPDATE ranking_season_snapshot SET display_name = ?, profile_image_key = NULL WHERE usuario_id = ?',
      [NOME_ANONIMO, alvo.id],
    );
  }

  /**
   * Anonimiza a conta: remove os dados pessoais e encerra o acesso, mas mantém o
   * progresso sem identificação para não distorcer relatórios e rankings da turma.
   */
  async anonimizar(ator: LgpdAtor, usuarioId: number, motivo: string) {
    const motivoLimpo = motivo?.trim();
    if (!motivoLimpo || motivoLimpo.length < 5 || motivoLimpo.length > 300)
      throw new BadRequestException(
        'Informe um motivo entre 5 e 300 caracteres',
      );
    if (usuarioId === ator.atorId)
      throw new BadRequestException('Você não pode anonimizar a própria conta');

    const anonimizado = await this.dataSource.transaction(async (manager) => {
      const alvo = await this.carregarAlvo(manager, ator, usuarioId, true);
      if (alvo.anonimizado_em)
        throw new BadRequestException('Esta conta já foi anonimizada');
      if (alvo.role === Role.ADMIN && alvo.empresa_id) {
        const outros = await manager.count(Usuario, {
          where: {
            empresa_id: alvo.empresa_id,
            role: Role.ADMIN,
            active: true,
          },
        });
        if (alvo.active && outros <= 1)
          throw new BadRequestException(
            'A escola precisa manter ao menos um administrador ativo',
          );
      }
      await this.aplicarAnonimizacao(manager, alvo);
      await this.auditar(manager, ator, alvo, 'lgpd.conta_anonimizada', {
        motivo: motivoLimpo,
      });
      return alvo;
    });
    this.eventEmitter.emit(ACCOUNT_CHANGED_EVENT, { userId: anonimizado.id });
    return { sucesso: true };
  }

  /** A escola (ou a plataforma) registra a situação do consentimento do responsável. */
  async registrarConsentimento(
    ator: LgpdAtor,
    usuarioId: number,
    status: string,
    observacao?: string,
  ) {
    if (!['confirmado', 'revogado', 'pendente'].includes(status))
      throw new BadRequestException('Situação de consentimento inválida');
    const nota = observacao?.trim() || null;
    if (nota && nota.length > 255)
      throw new BadRequestException('A observação deve ter até 255 caracteres');
    if (status === 'confirmado' && !nota)
      throw new BadRequestException(
        'Descreva como o consentimento foi obtido (ex.: termo assinado em 03/12)',
      );
    await this.dataSource.transaction(async (manager) => {
      const alvo = await this.carregarAlvo(manager, ator, usuarioId, true);
      if (alvo.role !== Role.USER)
        throw new BadRequestException('Consentimento se aplica a alunos');
      if (alvo.anonimizado_em)
        throw new BadRequestException('Conta anonimizada');
      await manager.update(Usuario, alvo.id, {
        consentimento_status: status,
        consentimento_origem: 'escola',
        consentimento_registrado_em: new Date(),
        consentimento_registrado_por: ator.atorId,
        consentimento_observacao: nota,
      });
      await this.auditar(manager, ator, alvo, 'lgpd.consentimento_registrado', {
        de: alvo.consentimento_status,
        para: status,
        observacao: nota,
      });
    });
    return { sucesso: true };
  }

  static readonly statusValidos = CONSENTIMENTO_STATUS;
}
