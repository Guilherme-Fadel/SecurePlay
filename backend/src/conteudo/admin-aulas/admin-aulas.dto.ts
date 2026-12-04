import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDefined,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  Max,
} from 'class-validator';
import { AulaType } from '../aula/aula.entity';
import { CONTENT_UPLOAD_TYPES } from '../s3/upload-policy';

/** Textos daqui passam também pela limpeza do documento (sem HTML, sem invisíveis). */
export class AulaMetadadosDto {
  @IsOptional()
  @IsString()
  @MaxLength(150)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsEnum(AulaType)
  type?: AulaType;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  xp?: number;

  /** Minutos estimados. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(600)
  duration?: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  section_name?: string;
}

/** `title` e `type` são obrigatórios aqui; o serviço confere. */
export class CriarAulaDto extends AulaMetadadosDto {
  @IsInt()
  @Min(1)
  modulo_id: number;

  /** Posição no módulo (1 = primeira). Sem valor, entra no fim. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  posicao?: number;
}

export class SalvarRascunhoDto {
  /** Revisão lida. 0 quando ainda não existe rascunho. */
  @IsInt()
  @Min(0)
  revisao: number;

  /** Validado por `validarDocumento` no serviço, campo a campo. */
  @IsDefined()
  documento: unknown;
}

export class PublicarDto {
  @IsInt()
  @Min(1)
  revisao: number;
}

export class MidiaDto {
  @IsIn(['imagem', 'video'])
  tipo: 'imagem' | 'video';

  @IsIn([...CONTENT_UPLOAD_TYPES.page, ...CONTENT_UPLOAD_TYPES.video])
  contentType: string;
}

export class OrdemAulasDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsInt({ each: true })
  @Min(1, { each: true })
  aulaIds: number[];
}
