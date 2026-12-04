import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { AulaDocumento } from '../aula-documento/aula-documento.contrato';

export enum StatusVersao {
  RASCUNHO = 'rascunho',
  PUBLICADA = 'publicada',
  ARQUIVADA = 'arquivada',
}

/**
 * Uma versão do documento de uma aula em blocos (ADR 0004).
 * Criada pela migration CreateAulaVersao1794528000000; fora do synchronize.
 */
@Entity({ name: 'aula_versao', synchronize: false })
export class AulaVersao {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  aula_id: number;

  /** Sequencial por aula; nulo enquanto for rascunho. */
  @Column({ type: 'int', nullable: true })
  numero: number | null;

  @Column({ type: 'enum', enum: StatusVersao, default: StatusVersao.RASCUNHO })
  status: StatusVersao;

  /** Sempre um documento já validado por `validarDocumento`. */
  @Column('json')
  conteudo: AulaDocumento;

  /** Sobe a cada salvamento; o cliente manda a que leu para não sobrescrever outra aba. */
  @Column({ type: 'int', default: 1 })
  revisao: number;

  @Column({ type: 'int', nullable: true })
  criado_por_id: number | null;

  @Column({ type: 'int', nullable: true })
  publicado_por_id: number | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  publicado_em: Date | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  created_at: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updated_at: Date;
}
