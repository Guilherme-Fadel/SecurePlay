import { IsString, Matches, MaxLength } from 'class-validator';

/** O formato fino do e-mail é conferido no serviço (normalizarEmail). */
export class EmailResponsavelDto {
  @IsString()
  @MaxLength(254, { message: 'Informe um e-mail válido.' })
  email: string;
}

/** Token de confirmação ou de descadastro: 32 bytes em base64url. */
export class TokenResponsavelDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/, { message: 'Link inválido ou expirado' })
  token: string;
}
