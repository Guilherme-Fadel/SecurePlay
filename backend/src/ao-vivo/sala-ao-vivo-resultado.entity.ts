import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Pontuação final de um aluno numa sala ao vivo (sem XP nem moedas). */
@Entity({ name: 'sala_ao_vivo_resultado', synchronize: false })
export class SalaAoVivoResultado {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  sala_id: number;

  @Column()
  usuario_id: number;

  /** Apelido mostrado aos colegas no momento da sala (regra S10). */
  @Column({ type: 'varchar', length: 40 })
  apelido: string;

  @Column({ type: 'smallint', unsigned: true })
  posicao: number;

  @Column({ type: 'int', unsigned: true })
  pontos: number;

  @Column({ type: 'tinyint', unsigned: true })
  acertos: number;

  @Column({ type: 'tinyint', unsigned: true })
  respondidas: number;
}
