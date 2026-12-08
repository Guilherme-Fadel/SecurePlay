import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { StatusVersao } from '../aula-versao/aula-versao.entity';
import type { PlanoAulaDocumento } from './plano-aula.contrato';

/**
 * Versão do plano de aula de um módulo (P6), no mesmo modelo de `aula_versao`:
 * um rascunho por módulo e versões numeradas, só uma publicada.
 * Migration BnccEPlanosDeAula1795996800000; fora do synchronize.
 */
@Entity({ name: 'plano_aula_versao', synchronize: false })
export class PlanoAulaVersao {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  modulo_id: number;

  /** Sequencial por módulo; nulo enquanto for rascunho. */
  @Column({ type: 'int', nullable: true })
  numero: number | null;

  @Column({ type: 'enum', enum: StatusVersao, default: StatusVersao.RASCUNHO })
  status: StatusVersao;

  /** Sempre um documento já validado por `validarPlano`. */
  @Column('json')
  conteudo: PlanoAulaDocumento;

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
