import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Preferências de acessibilidade da própria conta (P10). Criada pela migration
 * UsuarioPreferenciaAcessibilidade1795737600000; fora do synchronize. Sem linha =
 * tudo no padrão.
 */
@Entity({ name: 'usuario_preferencia_acessibilidade', synchronize: false })
export class UsuarioPreferenciaAcessibilidade {
  @PrimaryColumn()
  usuario_id: number;

  /** 0 = normal, 1 = grande, 2 = muito grande. */
  @Column({ type: 'tinyint', unsigned: true, default: 0 })
  texto: number;

  @Column({ type: 'boolean', default: false })
  alto_contraste: boolean;

  /** Liga a redução; desligado ainda segue o `prefers-reduced-motion` do aparelho. */
  @Column({ type: 'boolean', default: false })
  menos_animacoes: boolean;

  @Column({ type: 'boolean', default: false })
  fonte_leitura: boolean;

  /** Mostra os botões "Ouvir" (leitura pelo próprio navegador). */
  @Column({ type: 'boolean', default: false })
  leitura_voz: boolean;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  created_at: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6 })
  updated_at: Date;
}
