import {
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

/** Confirmação do platform_admin: o código atual do app autenticador dele. */
export class MfaRecoveryResetDto {
  @IsString()
  @Matches(/^\d{6}$/, { message: 'O código deve ter 6 dígitos.' })
  code: string;
}

/** Abertura do recadastro pelo link: token do e-mail, identificador e senha. */
export class MfaRecoveryStartDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/, { message: 'Link de recuperação inválido.' })
  token: string;

  @IsString()
  @MinLength(3)
  @MaxLength(100)
  identifier: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  password: string;
}
