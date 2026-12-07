import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Usuario } from '../../usuario/usuario.entity';
import type { NivelJogo, PartidaNoHistorico } from '../nivel/nivel-regras';

/**
 * Nível adaptativo do aluno em um jogo do arcade (J8). Criada pela migração
 * ArcadeNivelAdaptativo1795651200000; fora do synchronize. `historico` guarda só as
 * últimas 5 partidas concluídas ({ run, acerto, nivel }).
 */
@Entity({ name: 'arcade_nivel_aluno', synchronize: false })
export class ArcadeNivelAluno {
  @PrimaryColumn() usuario_id: number;
  @PrimaryColumn({ type: 'varchar', length: 40 }) game_key: string;
  @ManyToOne(() => Usuario, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'usuario_id',
    foreignKeyConstraintName: 'fk_arcade_nivel_aluno_usuario',
  })
  usuario: Usuario;
  @Column({ type: 'tinyint', unsigned: true }) nivel: NivelJogo;
  @Column({ type: 'json' }) historico: PartidaNoHistorico[];
  @UpdateDateColumn({ type: 'datetime', precision: 6 }) updated_at: Date;
}
