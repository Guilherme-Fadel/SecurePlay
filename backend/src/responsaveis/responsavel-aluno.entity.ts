import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type StatusResponsavel = 'pendente' | 'confirmado' | 'descadastrado';

/**
 * E-mail do responsável pelo aluno, cadastrado pela escola. Criado pela migration
 * CreateResponsaveis1795305600000; fora do synchronize. Nunca sai para o aluno: só
 * a gestão no escopo da turma vê (mascarado na lista, completo ao editar).
 */
@Entity({ name: 'responsavel_aluno', synchronize: false })
export class ResponsavelAluno {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  aluno_id: number;

  @Column()
  empresa_id: number;

  @Column({ type: 'varchar', length: 254 })
  email: string;

  @Column({
    type: 'enum',
    enum: ['pendente', 'confirmado', 'descadastrado'],
    default: 'pendente',
  })
  status: StatusResponsavel;

  /** SHA-256 do token de confirmação (uso único); `null` depois de usado. */
  @Column({ type: 'char', length: 64, nullable: true })
  confirmacao_token_hash: string | null;

  @Column({ type: 'datetime', nullable: true })
  confirmacao_expira_em: Date | null;

  /** `null` com status pendente: confirmação na fila do limite diário de e-mails. */
  @Column({ type: 'datetime', nullable: true })
  confirmacao_enviada_em: Date | null;

  @Column({ type: 'datetime', nullable: true })
  confirmado_em: Date | null;

  /** Base do token de descadastro (HMAC com chave do servidor); não é o token. */
  @Column({ type: 'char', length: 43 })
  descadastro_chave: string;

  @Column({ type: 'char', length: 64 })
  descadastro_token_hash: string;

  @Column({ type: 'datetime', nullable: true })
  descadastrado_em: Date | null;

  /** Segunda-feira (`YYYY-MM-DD`) da última semana resumida por e-mail. */
  @Column({ type: 'date', nullable: true })
  ultimo_resumo_semana: string | null;

  @Column({ type: 'datetime', nullable: true })
  ultimo_resumo_em: Date | null;

  @Column({ type: 'int', nullable: true })
  criado_por: number | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  created_at: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updated_at: Date;
}
