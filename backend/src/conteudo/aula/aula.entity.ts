import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Modulo } from '../modulo/modulo.entity';

/** `legado`: conteúdo em `pages`/`content_url`. `blocos`: documento publicado (ADR 0004). */
export enum FormatoConteudo {
  LEGADO = 'legado',
  BLOCOS = 'blocos',
}

export enum AulaType {
  VIDEO = 'video',
  QUADRINHO = 'quadrinho',
  TEXTO = 'texto',
}

@Entity()
@Index('uq_aula_modulo_order', ['modulo_id', 'order'], { unique: true })
export class Aula {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Modulo)
  @JoinColumn({ name: 'modulo_id' })
  modulo: Modulo;

  @Column()
  modulo_id: number;

  @Column({ length: 150 })
  title: string;

  @Column({ length: 1000, nullable: true })
  description: string;

  @Column({ type: 'enum', enum: AulaType, default: AulaType.VIDEO })
  type: AulaType;

  @Column({ length: 500, nullable: true })
  content_url: string;

  @Column('json', { nullable: true })
  pages: string[];

  @Column({ default: 0 })
  duration: number;

  @Column({ default: 0 })
  xp: number;

  @Column({ default: 0 })
  order: number;

  @Column({ length: 100, nullable: true })
  section_name: string;

  @Column({ default: true })
  active: boolean;

  @Column({
    type: 'enum',
    enum: FormatoConteudo,
    default: FormatoConteudo.LEGADO,
  })
  formato_conteudo: FormatoConteudo;

  /** Versão publicada em `aula_versao` (sem FK: ver migration 1794528000000). */
  @Column({ type: 'int', nullable: true })
  versao_publicada_id: number | null;
}
