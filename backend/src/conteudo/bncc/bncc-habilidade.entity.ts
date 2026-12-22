import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Habilidade ou competência da BNCC (R8). Criada pela migration
 * BnccEPlanosDeAula1795996800000; fora do synchronize. Não é apagada pelo
 * console, só desativada: aulas antigas e relatórios continuam apontando para ela.
 */
@Entity({ name: 'bncc_habilidade', synchronize: false })
export class BnccHabilidade {
  @PrimaryGeneratedColumn()
  id: number;

  /** Código oficial (`EF15LP01`) ou da plataforma (`CG5`), sempre em maiúsculas. */
  @Column({ length: 20 })
  codigo: string;

  @Column({ length: 600 })
  descricao: string;

  /** Eixo, componente ou categoria (`Competência geral`, `Língua Portuguesa`). */
  @Column({ length: 100, default: '' })
  eixo: string;

  /** Anos do Ensino Fundamental (1 a 9); nulos = sem ano definido. */
  @Column({ type: 'tinyint', unsigned: true, nullable: true })
  ano_inicial: number | null;

  @Column({ type: 'tinyint', unsigned: true, nullable: true })
  ano_final: number | null;

  @Column({ type: 'boolean', default: true })
  ativo: boolean;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  created_at: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updated_at: Date;
}
