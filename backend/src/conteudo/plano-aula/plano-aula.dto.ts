import { IsDefined, IsIn, IsInt, Min } from 'class-validator';
import { MATERIAL_TIPOS } from './plano-aula.contrato';

export class SalvarPlanoDto {
  /** Revisão lida. 0 quando ainda não existe rascunho. */
  @IsInt()
  @Min(0)
  revisao: number;

  /** Validado por `validarPlano` no serviço, campo a campo. */
  @IsDefined()
  documento: unknown;
}

export class PublicarPlanoDto {
  @IsInt()
  @Min(1)
  revisao: number;
}

export class MaterialPlanoDto {
  @IsIn(Object.keys(MATERIAL_TIPOS))
  contentType: string;
}
