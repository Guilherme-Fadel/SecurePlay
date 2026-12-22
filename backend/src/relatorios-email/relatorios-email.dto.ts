import { IsBoolean, IsString, Matches } from 'class-validator';

export class PreferenciaRelatorioEmailDto {
  @IsBoolean({ message: 'Informe se quer receber o relatório.' })
  ativo: boolean;
}

/** Token de descadastro: 32 bytes em base64url. */
export class TokenRelatorioEmailDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/, { message: 'Link inválido ou expirado' })
  token: string;
}
