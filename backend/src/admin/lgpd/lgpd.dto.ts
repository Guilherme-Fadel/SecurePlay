import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class AnonimizarUsuarioDto {
  @IsString()
  @MaxLength(300)
  motivo: string;
}

export class RegistrarConsentimentoDto {
  @IsIn(['confirmado', 'revogado', 'pendente'])
  status: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  observacao?: string;
}
