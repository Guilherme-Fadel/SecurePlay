import { IsIn, IsOptional, IsString, Matches } from 'class-validator';

/** `?ordenar=<coluna>&direcao=asc|desc` da grid do console; a coluna passa pela lista branca de cada serviço. */
export class OrdenacaoGridDto {
  @IsOptional()
  @IsString()
  @Matches(/^[a-z_]{1,32}$/i)
  ordenar?: string;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  direcao?: 'asc' | 'desc';
}
