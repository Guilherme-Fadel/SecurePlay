import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Vínculo de uma conta com a identidade de um provedor externo (A8). Criada pela
 * migration LoginExterno1796083200000; fora do synchronize.
 */
@Entity({ name: 'usuario_login_externo', synchronize: false })
export class UsuarioLoginExterno {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  usuario_id: number;

  @Column({ type: 'varchar', length: 20 })
  provedor: string;

  @Column({ type: 'varchar', length: 255 })
  sub: string;

  /** E-mail verificado no momento do vínculo (exibição e auditoria). */
  @Column({ type: 'varchar', length: 255, nullable: true })
  email: string | null;

  @Column({
    type: 'datetime',
    precision: 6,
    default: () => 'CURRENT_TIMESTAMP(6)',
  })
  criado_em: Date;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  ultimo_uso_em: Date | null;
}
