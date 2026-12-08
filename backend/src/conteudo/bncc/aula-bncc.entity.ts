import { Entity, PrimaryColumn } from 'typeorm';

/**
 * Habilidade da BNCC marcada numa versão da aula (R8). A marcação é da versão:
 * o rascunho publicado leva as dele. Migration BnccEPlanosDeAula1795996800000.
 */
@Entity({ name: 'aula_bncc', synchronize: false })
export class AulaBncc {
  @PrimaryColumn()
  aula_versao_id: number;

  @PrimaryColumn()
  habilidade_id: number;
}
