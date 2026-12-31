import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MATERIAL_TIPOS } from './plano-aula.contrato';
import { OrdenacaoGridDto } from '../../common/validators/ordenacao-grid.dto';

export const TIPOS_PLANO = ['modulo', 'aula'] as const;
export type TipoPlano = (typeof TIPOS_PLANO)[number];
export const TITULO_PLANO_MAX = 120;

export class ListarPlanosDto extends OrdenacaoGridDto {
  @IsOptional()
  @IsIn(TIPOS_PLANO)
  tipo?: TipoPlano;

  /** `meus` (padrão do professor) ou `escola` (só direção e coordenação). */
  @IsOptional()
  @IsIn(['meus', 'escola'])
  de?: 'meus' | 'escola';

  @IsOptional()
  @IsString()
  @MaxLength(120)
  busca?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  modulo?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page?: number;
}

export class CriarPlanoDto {
  @IsIn(TIPOS_PLANO)
  tipo: TipoPlano;

  @IsInt()
  @Min(1)
  modulo_id: number;

  /** Obrigatório no plano de aula; ignorado no plano de módulo. */
  @IsOptional()
  @IsInt()
  @Min(1)
  aula_id?: number | null;

  @IsString()
  @MaxLength(TITULO_PLANO_MAX)
  titulo: string;

  /** Validado por `validarPlano` no serviço, campo a campo. */
  @IsDefined()
  documento: unknown;
}

export class SalvarPlanoDto {
  /** Revisão lida: quem salvar com revisão velha recebe conflito. */
  @IsInt()
  @Min(1)
  revisao: number;

  @IsString()
  @MaxLength(TITULO_PLANO_MAX)
  titulo: string;

  @IsDefined()
  documento: unknown;
}

export class VincularTurmasDto {
  /** Turmas que devem usar o plano (entre as que quem pede pode editar). */
  @IsArray()
  @ArrayMaxSize(200)
  @IsInt({ each: true })
  @Min(1, { each: true })
  turmaIds: number[];

  /** Troca o plano que a turma já usa naquele módulo/aula. Sem ele, conflito = 409. */
  @IsOptional()
  @IsBoolean()
  substituir?: boolean;
}

export class MaterialPlanoDto {
  @IsIn(Object.keys(MATERIAL_TIPOS))
  contentType: string;
}
