import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { OrdenacaoGridDto } from '../../common/validators/ordenacao-grid.dto';

/** Campos do catálogo; a limpeza fina (código, HTML, anos) fica em `limparHabilidade`. */
export class HabilidadeDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  codigo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1200)
  descricao?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  eixo?: string;

  @IsOptional()
  @ValidateIf((_, valor) => valor !== null)
  @IsInt()
  @Min(1)
  @Max(9)
  ano_inicial?: number | null;

  @IsOptional()
  @ValidateIf((_, valor) => valor !== null)
  @IsInt()
  @Min(1)
  @Max(9)
  ano_final?: number | null;

  @IsOptional()
  @IsBoolean()
  ativo?: boolean;
}

export class ListarHabilidadesDto extends OrdenacaoGridDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  busca?: string;

  /** `ativas` (padrão do seletor do editor) ou `todas` (tela do catálogo). */
  @IsOptional()
  @IsIn(['ativas', 'todas'])
  situacao?: 'ativas' | 'todas';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page?: number;
}
