import { IsArray, IsOptional, IsString, MaxLength } from 'class-validator';

export class CallbackExternoDto {
  @IsString()
  @MaxLength(2048)
  code: string;

  @IsString()
  @MaxLength(256)
  state: string;
}

export class DesvincularExternoDto {
  @IsString()
  @MaxLength(256)
  senhaAtual: string;
}

export class DominiosGoogleDto {
  @IsArray()
  @IsString({ each: true })
  @MaxLength(253, { each: true })
  dominios: string[];
}

export class CallbackDiretoQuery {
  @IsOptional() @IsString() @MaxLength(2048) code?: string;
  @IsOptional() @IsString() @MaxLength(256) state?: string;
  @IsOptional() @IsString() @MaxLength(256) error?: string;
}
