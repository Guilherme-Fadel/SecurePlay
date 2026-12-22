import { IsBoolean, IsIn, IsInt } from 'class-validator';

export const NIVEIS_TEXTO = [0, 1, 2] as const;
export type NivelTexto = (typeof NIVEIS_TEXTO)[number];

/** Corpo do PUT: o conjunto inteiro das preferências (substitui o anterior). */
export class PreferenciaAcessibilidadeDto {
  @IsInt({ message: 'Escolha o tamanho do texto.' })
  @IsIn(NIVEIS_TEXTO, { message: 'Escolha o tamanho do texto.' })
  texto: NivelTexto;

  @IsBoolean({ message: 'Informe se quer alto contraste.' })
  alto_contraste: boolean;

  @IsBoolean({ message: 'Informe se quer menos animações.' })
  menos_animacoes: boolean;

  @IsBoolean({ message: 'Informe se quer a fonte para leitura fácil.' })
  fonte_leitura: boolean;

  @IsBoolean({ message: 'Informe se quer ler em voz alta.' })
  leitura_voz: boolean;
}

export interface PreferenciaAcessibilidade {
  texto: NivelTexto;
  alto_contraste: boolean;
  menos_animacoes: boolean;
  fonte_leitura: boolean;
  leitura_voz: boolean;
}

export const PREFERENCIA_PADRAO: Readonly<PreferenciaAcessibilidade> =
  Object.freeze({
    texto: 0,
    alto_contraste: false,
    menos_animacoes: false,
    fonte_leitura: false,
    leitura_voz: false,
  });
