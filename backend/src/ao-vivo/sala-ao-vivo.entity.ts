import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { FonteTipo } from './ao-vivo.tipos';

/** Pergunta como ficou no relatório: texto, alternativas, certa e distribuição das respostas. */
export interface PerguntaRegistrada {
  texto: string;
  alternativas: string[];
  correta: number;
  distribuicao: number[];
  respostas: number;
  acertos: number;
}

/** Criada pela migration CreateSalaAoVivo1795564800000; fora do synchronize. */
@Entity({ name: 'sala_ao_vivo', synchronize: false })
export class SalaAoVivo {
  @PrimaryGeneratedColumn()
  id: number;

  /** Id da sala no Redis: torna a gravação do encerramento idempotente. */
  @Column({ type: 'char', length: 36 })
  chave: string;

  @Column()
  turma_id: number;

  @Column()
  criado_por: number;

  @Column({ type: 'enum', enum: ['aula', 'banco'] })
  fonte: FonteTipo;

  @Column()
  fonte_id: number;

  @Column({ type: 'varchar', length: 150 })
  fonte_titulo: string;

  @Column({ type: 'tinyint', unsigned: true })
  tempo_pergunta: number;

  @Column({ type: 'tinyint', unsigned: true })
  total_perguntas: number;

  @Column({ type: 'tinyint', unsigned: true })
  participantes: number;

  @Column({ type: 'json' })
  perguntas: PerguntaRegistrada[];

  @Column({ type: 'datetime' })
  iniciada_em: Date;

  @Column({ type: 'datetime' })
  encerrada_em: Date;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  created_at: Date;
}
