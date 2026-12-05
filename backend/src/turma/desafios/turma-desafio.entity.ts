import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type StatusDesafio =
  | 'em_andamento'
  | 'concluido'
  | 'nao_batido'
  | 'cancelado';

export const STATUS_DESAFIO: StatusDesafio[] = [
  'em_andamento',
  'concluido',
  'nao_batido',
  'cancelado',
];

/** Criada pela migration CreateTurmaDesafio1795132800000; fora do synchronize. */
@Entity({ name: 'turma_desafio', synchronize: false })
export class TurmaDesafio {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  turma_id: number;

  @Column()
  criado_por: number;

  @Column({ type: 'varchar', length: 40 })
  game_key: string;

  @Column({ type: 'smallint', unsigned: true })
  meta: number;

  /** Segunda-feira da semana no calendário de Brasília (`YYYY-MM-DD`). */
  @Column({ type: 'date' })
  semana_inicio: string;

  /** Igual a `semana_inicio` enquanto não cancelado; `null` depois (índice único). */
  @Column({ type: 'date', nullable: true })
  semana_ativa: string | null;

  /** Segunda 00:00 de Brasília ou, criado no meio da semana, o momento da criação. */
  @Column({ type: 'datetime' })
  comeca_em: Date;

  /** Exclusivo: segunda seguinte 00:00 de Brasília (a semana vai até domingo 23:59:59). */
  @Column({ type: 'datetime' })
  termina_em: Date;

  @Column({ type: 'enum', enum: STATUS_DESAFIO, default: 'em_andamento' })
  status: StatusDesafio;

  @Column({ type: 'datetime', nullable: true })
  concluido_em: Date | null;

  /** Partidas contadas no fechamento (concluído ou não batido); o histórico não muda depois. */
  @Column({ type: 'smallint', unsigned: true, nullable: true })
  total_final: number | null;

  @Column({ type: 'datetime', nullable: true })
  aviso_inicio_em: Date | null;

  @Column({ type: 'datetime', nullable: true })
  aviso_conclusao_em: Date | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  created_at: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updated_at: Date;
}
