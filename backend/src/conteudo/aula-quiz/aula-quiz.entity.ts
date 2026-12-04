import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Aula } from '../aula/aula.entity';

@Entity()
@Index('ux_aula_quiz_aula_chave', ['aula_id', 'chave'], { unique: true })
export class AulaQuiz {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Aula)
  @JoinColumn({ name: 'aula_id' })
  aula: Aula;

  @Column()
  aula_id: number;

  @Column({ length: 500 })
  text: string;

  @Column('json')
  options: string[];

  @Column()
  correct_index: number;

  @Column({ default: 0 })
  order: number;

  /** Mostrada ao aluno só depois da correção. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  explicacao: string | null;

  /** Id da pergunta no documento da aula em blocos; nulo nas perguntas antigas. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  chave: string | null;
}
