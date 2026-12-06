import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

export type TipoRelatorioEmail = 'semanal_professor' | 'mensal_escola';
export const TIPOS_RELATORIO_EMAIL: TipoRelatorioEmail[] = [
  'semanal_professor',
  'mensal_escola',
];

/**
 * Preferência e controle de envio dos relatórios agendados (R7), por pessoa e
 * tipo. Criada pela migration RelatorioEmail1795478400000; fora do synchronize.
 * Sem linha = ligado (padrão).
 */
@Entity({ name: 'relatorio_email_preferencia', synchronize: false })
export class RelatorioEmailPreferencia {
  @PrimaryColumn()
  usuario_id: number;

  @PrimaryColumn({
    type: 'enum',
    enum: TIPOS_RELATORIO_EMAIL,
  })
  tipo: TipoRelatorioEmail;

  @Column({ type: 'boolean', default: true })
  ativo: boolean;

  /** Base do token de descadastro (HMAC com a chave do servidor). */
  @Column({ type: 'char', length: 43 })
  descadastro_chave: string;

  /** SHA-256 do token de descadastro; o token em si nunca fica no banco. */
  @Column({ type: 'char', length: 64 })
  descadastro_token_hash: string;

  @Column({ type: 'datetime', nullable: true })
  desligado_em: Date | null;

  /** Último período enviado: segunda `YYYY-MM-DD` (semanal) ou `YYYY-MM` (mensal). */
  @Column({ type: 'varchar', length: 10, nullable: true })
  ultimo_periodo: string | null;

  @Column({ type: 'datetime', nullable: true })
  ultimo_envio_em: Date | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  created_at: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updated_at: Date;
}
