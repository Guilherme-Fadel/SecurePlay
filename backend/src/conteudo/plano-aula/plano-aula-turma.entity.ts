import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { PlanoAulaDocumento } from './plano-aula.contrato';

/**
 * Plano de aula adaptado para uma turma (P6): um por turma e módulo, escrito pelo
 * professor vinculado, pela coordenação ou pela direção. Sem ele, a turma vê o
 * plano publicado pela SecurePlay. Migration PlanoAulaTurma1796169600000.
 */
@Entity({ name: 'plano_aula_turma', synchronize: false })
export class PlanoAulaTurma {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  turma_id: number;

  @Column()
  modulo_id: number;

  /** Sempre um documento já validado por `validarPlano`. */
  @Column('json')
  conteudo: PlanoAulaDocumento;

  @Column({ type: 'int', default: 1 })
  revisao: number;

  @Column({ type: 'int', nullable: true })
  criado_por_id: number | null;

  @Column({ type: 'int', nullable: true })
  atualizado_por_id: number | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  created_at: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updated_at: Date;
}
