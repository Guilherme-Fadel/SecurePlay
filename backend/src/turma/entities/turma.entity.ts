import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { FaixaEtaria } from '../../arcade/nivel/nivel-regras';

/** Criada pela migration CreateTurmas1793577600000; fora do synchronize. */
@Entity({ name: 'turma', synchronize: false })
export class Turma {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  empresa_id: number;

  @Column({ type: 'varchar', length: 80 })
  nome: string;

  @Column({ type: 'smallint' })
  ano_letivo: number;

  @Column({ type: 'boolean', default: true })
  ativa: boolean;

  /** Faixa etária da turma para os jogos ('6-8' | '9-10'); migração 1795651200000. */
  @Column({ type: 'varchar', length: 5, default: '9-10' })
  faixa_etaria: FaixaEtaria;

  /** Nível travado para todos os jogos (1 a 3); nulo = automático. */
  @Column({ type: 'tinyint', unsigned: true, nullable: true })
  nivel_jogos: number | null;

  /** Nível travado por jogo ({ slug: 1 a 3 }); vale mais que `nivel_jogos`. */
  @Column({ type: 'json', nullable: true })
  niveis_jogos: Record<string, number> | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  created_at: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updated_at: Date;
}
