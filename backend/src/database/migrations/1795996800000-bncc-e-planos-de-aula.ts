import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

/**
 * R8 (alinhamento com a BNCC) e P6 (planos de aula). Só tabelas novas, fora do
 * synchronize; nenhuma tabela existente muda.
 *
 * - `bncc_habilidade`: catálogo de habilidades e competências que a plataforma
 *   cadastra no console. Nasce só com as 10 competências gerais (códigos `CG1` a
 *   `CG10`, identificadores da plataforma: a BNCC não dá código às competências
 *   gerais). Nunca é apagada pelo console, só desativada, para os relatórios.
 * - `aula_bncc`: habilidades marcadas numa versão da aula (rascunho ou
 *   publicada). A marcação acompanha a versão: o rascunho que vira publicado leva
 *   as dele, e o relatório lê as da versão no ar (`aula.versao_publicada_id`).
 * - `plano_aula_versao`: plano de aula do professor por módulo, com rascunho e
 *   versões publicadas como `aula_versao`.
 */
const HABILIDADE = new Table({
  name: 'bncc_habilidade',
  columns: [
    {
      name: 'id',
      type: 'int',
      isPrimary: true,
      isGenerated: true,
      generationStrategy: 'increment',
    },
    { name: 'codigo', type: 'varchar', length: '20' },
    { name: 'descricao', type: 'varchar', length: '600' },
    { name: 'eixo', type: 'varchar', length: '100', default: "''" },
    { name: 'ano_inicial', type: 'tinyint', unsigned: true, isNullable: true },
    { name: 'ano_final', type: 'tinyint', unsigned: true, isNullable: true },
    { name: 'ativo', type: 'tinyint', width: 1, default: 1 },
    {
      name: 'created_at',
      type: 'datetime',
      precision: 6,
      default: 'CURRENT_TIMESTAMP(6)',
    },
    {
      name: 'updated_at',
      type: 'datetime',
      precision: 6,
      default: 'CURRENT_TIMESTAMP(6)',
      onUpdate: 'CURRENT_TIMESTAMP(6)',
    },
  ],
  indices: [
    new TableIndex({
      name: 'ux_bncc_habilidade_codigo',
      columnNames: ['codigo'],
      isUnique: true,
    }),
  ],
});

const AULA_BNCC = new Table({
  name: 'aula_bncc',
  columns: [
    { name: 'aula_versao_id', type: 'int', isPrimary: true },
    { name: 'habilidade_id', type: 'int', isPrimary: true },
  ],
  indices: [
    new TableIndex({
      name: 'ix_aula_bncc_habilidade',
      columnNames: ['habilidade_id'],
    }),
  ],
  foreignKeys: [
    {
      name: 'fk_aula_bncc_versao',
      columnNames: ['aula_versao_id'],
      referencedTableName: 'aula_versao',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
    {
      name: 'fk_aula_bncc_habilidade',
      columnNames: ['habilidade_id'],
      referencedTableName: 'bncc_habilidade',
      referencedColumnNames: ['id'],
      onDelete: 'RESTRICT',
    },
  ],
});

const PLANO = new Table({
  name: 'plano_aula_versao',
  columns: [
    {
      name: 'id',
      type: 'int',
      isPrimary: true,
      isGenerated: true,
      generationStrategy: 'increment',
    },
    { name: 'modulo_id', type: 'int' },
    /** Número sequencial por módulo; nulo enquanto for rascunho. */
    { name: 'numero', type: 'int', isNullable: true },
    {
      name: 'status',
      type: 'enum',
      enum: ['rascunho', 'publicada', 'arquivada'],
      default: "'rascunho'",
    },
    { name: 'conteudo', type: 'json' },
    { name: 'revisao', type: 'int', default: 1 },
    { name: 'criado_por_id', type: 'int', isNullable: true },
    { name: 'publicado_por_id', type: 'int', isNullable: true },
    { name: 'publicado_em', type: 'datetime', precision: 6, isNullable: true },
    {
      name: 'created_at',
      type: 'datetime',
      precision: 6,
      default: 'CURRENT_TIMESTAMP(6)',
    },
    {
      name: 'updated_at',
      type: 'datetime',
      precision: 6,
      default: 'CURRENT_TIMESTAMP(6)',
      onUpdate: 'CURRENT_TIMESTAMP(6)',
    },
  ],
  indices: [
    new TableIndex({
      name: 'ux_plano_aula_versao_modulo_numero',
      columnNames: ['modulo_id', 'numero'],
      isUnique: true,
    }),
    new TableIndex({
      name: 'ix_plano_aula_versao_modulo_status',
      columnNames: ['modulo_id', 'status'],
    }),
  ],
  foreignKeys: [
    {
      name: 'fk_plano_aula_versao_modulo',
      columnNames: ['modulo_id'],
      referencedTableName: 'modulo',
      referencedColumnNames: ['id'],
      onDelete: 'CASCADE',
    },
    {
      name: 'fk_plano_aula_versao_criado_por',
      columnNames: ['criado_por_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'SET NULL',
    },
    {
      name: 'fk_plano_aula_versao_publicado_por',
      columnNames: ['publicado_por_id'],
      referencedTableName: 'usuario',
      referencedColumnNames: ['id'],
      onDelete: 'SET NULL',
    },
  ],
});

/**
 * As 10 competências gerais da BNCC, com o título e um resumo curto do texto
 * oficial. O dono do produto pode ajustar os textos no console.
 */
export const COMPETENCIAS_GERAIS: ReadonlyArray<[string, string]> = [
  [
    'CG1',
    'Conhecimento: valorizar e utilizar os conhecimentos sobre o mundo físico, social, cultural e digital para entender e explicar a realidade.',
  ],
  [
    'CG2',
    'Pensamento científico, crítico e criativo: investigar causas, elaborar e testar hipóteses e criar soluções com base nos conhecimentos das diferentes áreas.',
  ],
  [
    'CG3',
    'Repertório cultural: valorizar e fruir as diversas manifestações artísticas e culturais, das locais às mundiais.',
  ],
  [
    'CG4',
    'Comunicação: utilizar diferentes linguagens (verbal, corporal, visual, sonora e digital) para se expressar e partilhar informações, ideias e sentimentos.',
  ],
  [
    'CG5',
    'Cultura digital: compreender, utilizar e criar tecnologias digitais de informação e comunicação de forma crítica, significativa, reflexiva e ética.',
  ],
  [
    'CG6',
    'Trabalho e projeto de vida: valorizar a diversidade de saberes e fazer escolhas alinhadas ao projeto de vida, com liberdade, autonomia e responsabilidade.',
  ],
  [
    'CG7',
    'Argumentação: argumentar com base em fatos, dados e informações confiáveis para defender ideias que respeitem os direitos humanos.',
  ],
  [
    'CG8',
    'Autoconhecimento e autocuidado: conhecer-se, apreciar-se e cuidar da saúde física e emocional, reconhecendo as próprias emoções e as dos outros.',
  ],
  [
    'CG9',
    'Empatia e cooperação: exercitar a empatia, o diálogo, a resolução de conflitos e a cooperação, promovendo o respeito ao outro.',
  ],
  [
    'CG10',
    'Responsabilidade e cidadania: agir com autonomia, responsabilidade e determinação, com base em princípios éticos, democráticos, inclusivos e solidários.',
  ],
];

export const EIXO_COMPETENCIA_GERAL = 'Competência geral';

export class BnccEPlanosDeAula1795996800000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    if (!(await runner.hasTable(HABILIDADE.name)))
      await runner.createTable(HABILIDADE);
    if (!(await runner.hasTable(AULA_BNCC.name)))
      await runner.createTable(AULA_BNCC);
    if (!(await runner.hasTable(PLANO.name))) await runner.createTable(PLANO);
    // Seed idempotente: só entra o código que ainda não existe.
    for (const [codigo, descricao] of COMPETENCIAS_GERAIS) {
      await runner.query(
        'INSERT INTO `bncc_habilidade` (`codigo`, `descricao`, `eixo`, `ativo`) ' +
          'SELECT ?, ?, ?, 1 FROM DUAL WHERE NOT EXISTS ' +
          '(SELECT 1 FROM `bncc_habilidade` WHERE `codigo` = ?)',
        [codigo, descricao, EIXO_COMPETENCIA_GERAL, codigo],
      );
    }
  }

  /**
   * Apaga catálogo, marcações e planos de aula: só após backup. As aulas e os
   * módulos continuam como estão.
   */
  async down(runner: QueryRunner): Promise<void> {
    if (await runner.hasTable(PLANO.name)) await runner.dropTable(PLANO.name);
    if (await runner.hasTable(AULA_BNCC.name))
      await runner.dropTable(AULA_BNCC.name);
    if (await runner.hasTable(HABILIDADE.name))
      await runner.dropTable(HABILIDADE.name);
  }
}
