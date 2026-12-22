import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type TipoTarefa = 'aula' | 'jogo';
export type StatusTarefa = 'aberta' | 'cancelada';

/** Criada pela migration CreateTurmaTarefa1795046400000; fora do synchronize. */
@Entity({ name: 'turma_tarefa', synchronize: false })
export class TurmaTarefa {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  turma_id: number;

  @Column()
  criada_por: number;

  @Column({ type: 'enum', enum: ['aula', 'jogo'] })
  tipo: TipoTarefa;

  @Column({ type: 'int', nullable: true })
  aula_id: number | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  game_key: string | null;

  /** `null`: a tela usa o nome da aula ou do jogo. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  titulo: string | null;

  @Column({ type: 'varchar', length: 280, nullable: true })
  instrucao: string | null;

  @Column({ type: 'datetime' })
  comeca_em: Date;

  @Column({ type: 'datetime' })
  prazo: Date;

  @Column({ type: 'enum', enum: ['aberta', 'cancelada'], default: 'aberta' })
  status: StatusTarefa;

  /** Quando os alunos receberam o aviso de tarefa nova; `null` = ainda não. */
  @Column({ type: 'datetime', nullable: true })
  aviso_inicio_em: Date | null;

  /** Prazo que já recebeu o lembrete "vence amanhã"; mudar o prazo libera outro. */
  @Column({ type: 'datetime', nullable: true })
  lembrete_prazo: Date | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  created_at: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updated_at: Date;
}
