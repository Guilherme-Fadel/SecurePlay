import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Role } from '../auth/roles.enum';
import { Empresa } from '../empresa/empresa.entity';

@Entity()
export class Usuario {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 100 })
  name: string;

  @Column({ type: 'varchar', length: 24, nullable: true })
  nickname: string | null;

  @Column({ type: 'varchar', length: 24, nullable: true })
  nickname_pending: string | null;

  @Column({ type: 'varchar', length: 20, default: 'none' })
  nickname_request_status: 'none' | 'pending' | 'approved' | 'rejected';

  @Column({ default: false })
  nickname_onboarding_pending: boolean;

  @Column({ type: 'varchar', length: 255, nullable: true })
  profile_image_key: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  @Index('ux_usuario_email', { unique: true })
  email: string | null;

  @Column({
    type: 'varchar',
    length: 24,
    nullable: true,
    charset: 'ascii',
    collation: 'ascii_general_ci',
  })
  @Index('ux_usuario_username', { unique: true })
  username: string | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  @Index('ux_usuario_login_code', { unique: true })
  login_code: string | null;

  @Column({ type: 'date', nullable: true })
  birth_date: string | null;

  /** Versão dos termos/privacidade aceita no cadastro (ver common/legal/termos.ts). */
  @Column({ type: 'varchar', length: 20, nullable: true })
  termos_versao: string | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  termos_aceitos_em: Date | null;

  /** nao_exigido | pendente | confirmado | revogado (responsável de menor de 13 anos). */
  @Column({ type: 'varchar', length: 16, default: 'nao_exigido' })
  consentimento_status: string;

  /** Quem atesta: 'escola' (registro pela instituição) ou 'responsavel' (confirmação do próprio responsável). */
  @Column({ type: 'varchar', length: 24, nullable: true })
  consentimento_origem: string | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  consentimento_registrado_em: Date | null;

  @Column({ type: 'int', nullable: true })
  consentimento_registrado_por: number | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  consentimento_observacao: string | null;

  /** Criação da conta; base da retenção quando a pessoa nunca acessou. */
  @Column({
    type: 'datetime',
    precision: 6,
    default: () => 'CURRENT_TIMESTAMP(6)',
    select: false,
  })
  criado_em: Date;

  /** Preenchido quando a conta foi anonimizada (LGPD); a conta fica inativa e sem dados pessoais. */
  @Column({ type: 'datetime', precision: 6, nullable: true })
  anonimizado_em: Date | null;

  @Column({ type: 'datetime', nullable: true })
  email_verified_at: Date | null;

  @Column({ default: false })
  email_verification_required: boolean;

  @Column({ type: 'varchar', length: 64, nullable: true })
  email_verification_token_hash: string | null;

  @Column({ type: 'datetime', nullable: true })
  email_verification_expires_at: Date | null;

  @Column({ default: false })
  password_change_required: boolean;

  @Column({ type: 'varchar', length: 64, nullable: true })
  password_setup_token_hash: string | null;

  @Column({ type: 'datetime', nullable: true })
  password_setup_expires_at: Date | null;

  @Column({ type: 'datetime', nullable: true })
  password_setup_last_sent_at: Date | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  password_reset_token_hash: string | null;

  @Column({ type: 'datetime', nullable: true })
  password_reset_expires_at: Date | null;

  @Column({ type: 'datetime', nullable: true })
  trial_started_at: Date | null;

  @Column({ type: 'datetime', nullable: true })
  trial_ends_at: Date | null;

  @Column({ length: 255 })
  password: string;

  @Column({ default: 0 })
  level: number = 0;

  @Column({ default: true })
  active: boolean;

  @Column({ type: 'int', default: 0 })
  session_version: number;

  /** Cor base do personagem escolhida pelo aluno; nula usa a padrão pela rankKey. */
  @Column({ type: 'varchar', length: 16, nullable: true, default: null })
  character_color: string | null;

  @Column({ type: 'varchar', length: 20, default: 'user' })
  role: Role;

  /** Segredo TOTP cifrado (AES-256-GCM). Nunca sai nas respostas da API. */
  @Column({
    type: 'varchar',
    length: 255,
    nullable: true,
    select: false,
  })
  mfa_secret_encrypted: string | null;

  /** Preenchido quando o cadastro do MFA é confirmado; nulo = ainda não cadastrado. */
  @Column({ type: 'datetime', precision: 6, nullable: true })
  mfa_enabled_at: Date | null;

  /** Hashes SHA-256 hex dos códigos de recuperação ainda válidos. */
  @Column({ type: 'json', nullable: true, select: false })
  mfa_recovery_codes: string[] | null;

  /** MFA redefinido pela gestão da plataforma: login só pelo link de recuperação. */
  @Column({ default: false })
  mfa_reset_required: boolean;

  /** SHA-256 hex do token do link de recuperação do MFA (uso único). */
  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  mfa_reset_token_hash: string | null;

  @Column({ type: 'datetime', nullable: true, select: false })
  mfa_reset_expires_at: Date | null;

  /** Última sessão emitida (login ou confirmação do MFA). */
  @Column({ type: 'datetime', precision: 6, nullable: true, default: null })
  last_login_at: Date | null;

  /** Última requisição autenticada; gravada no máximo a cada 5 minutos. */
  @Column({ type: 'datetime', precision: 6, nullable: true, default: null })
  last_seen_at: Date | null;

  @Column({ nullable: true })
  empresa_id: number;

  @ManyToOne(() => Empresa, { nullable: true })
  @JoinColumn({ name: 'empresa_id' })
  empresa: Empresa;
}
