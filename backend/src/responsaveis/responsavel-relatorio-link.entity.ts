import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

export type OrigemRelatorio = 'resumo' | 'gestao';

/**
 * Link do relatório do aluno (só leitura). Token aleatório guardado só como hash.
 * Criado pela migration CreateResponsaveis1795305600000; fora do synchronize.
 */
@Entity({ name: 'responsavel_relatorio_link', synchronize: false })
export class ResponsavelRelatorioLink {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  aluno_id: number;

  /** `null`: prévia gerada pela gestão. */
  @Column({ type: 'int', nullable: true })
  responsavel_id: number | null;

  @Column({ type: 'char', length: 64 })
  token_hash: string;

  @Column({ type: 'enum', enum: ['resumo', 'gestao'] })
  origem: OrigemRelatorio;

  @Column({ type: 'int', nullable: true })
  criado_por: number | null;

  @Column({ type: 'datetime' })
  expira_em: Date;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  created_at: Date;
}
