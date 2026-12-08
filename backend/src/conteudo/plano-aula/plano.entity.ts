import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { PlanoAulaDocumento } from './plano-aula.contrato';
import type { TipoPlano } from './plano-aula.dto';

/**
 * Plano da biblioteca do professor (P6): do módulo inteiro ou de uma aula. É da
 * escola e de quem escreveu; as turmas usam por vínculo (`plano_turma`).
 * Migration BibliotecaDePlanos1796256000000.
 */
@Entity({ name: 'plano', synchronize: false })
export class Plano {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  empresa_id: number;

  @Column({ type: 'int', nullable: true })
  autor_id: number | null;

  @Column({ type: 'enum', enum: ['modulo', 'aula'] })
  tipo: TipoPlano;

  @Column()
  modulo_id: number;

  @Column({ type: 'int', nullable: true })
  aula_id: number | null;

  @Column({ length: 120 })
  titulo: string;

  /** Sempre um documento já validado por `validarPlano`. */
  @Column('json')
  conteudo: PlanoAulaDocumento;

  @Column({ type: 'int', default: 1 })
  revisao: number;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  created_at: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updated_at: Date;
}

/** Qual plano a turma usa em um módulo ou aula (um por alvo na turma). */
@Entity({ name: 'plano_turma', synchronize: false })
export class PlanoTurma {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  plano_id: number;

  @Column()
  turma_id: number;

  @Column({ type: 'enum', enum: ['modulo', 'aula'] })
  tipo: TipoPlano;

  /** Módulo (tipo modulo) ou aula (tipo aula). */
  @Column()
  alvo_id: number;

  @Column({ type: 'int', nullable: true })
  vinculado_por_id: number | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  created_at: Date;
}
