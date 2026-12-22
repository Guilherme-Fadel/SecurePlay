import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Certificado de conclusão de módulo. Criado pela migration
 * CreateCertificado1795219200000; fora do synchronize.
 *
 * Os campos de texto são um retrato do momento da emissão: se o aluno mudar de
 * nome, de turma ou de escola, ou se o módulo for renomeado, o certificado
 * continua com o que valia quando foi emitido. A conta excluída leva os
 * certificados junto (FK ON DELETE CASCADE) e a anonimização (LGPD) apaga os
 * certificados da conta, porque o nome real fica gravado aqui.
 */
@Entity({ name: 'certificado', synchronize: false })
export class Certificado {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  usuario_id: number;

  @Column()
  modulo_id: number;

  @Column({ type: 'varchar', length: 16 })
  codigo: string;

  @Column({ type: 'varchar', length: 100 })
  nome_aluno: string;

  @Column({ type: 'varchar', length: 80, nullable: true })
  turma_nome: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  escola_nome: string | null;

  @Column({ type: 'varchar', length: 150 })
  modulo_titulo: string;

  @Column({ type: 'datetime', precision: 6 })
  concluido_em: Date;

  @Column({ type: 'datetime', precision: 6 })
  emitido_em: Date;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  revogado_em: Date | null;
}
