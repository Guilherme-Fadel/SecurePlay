import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { OrdenacaoGridDto } from '../../common/validators/ordenacao-grid.dto';

/** Paginação das listas de turma, com a ordenação pelo cabeçalho da grid. */
export class PaginacaoDto extends OrdenacaoGridDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  busca?: string;
}

export class ListarTurmasDto extends PaginacaoDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2020)
  @Max(2100)
  ano_letivo?: number;

  @IsOptional()
  @IsIn(['ativa', 'arquivada'])
  situacao?: 'ativa' | 'arquivada';
}

/** Listagem da plataforma: todas as escolas ou só a escolhida no filtro. */
export class ListarTurmasPlataformaDto extends ListarTurmasDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  empresa_id?: number;
}
