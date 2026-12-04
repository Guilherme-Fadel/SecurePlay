import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { DataLevel } from '../entities/data-item.entity';
import {
  PhishingDifficulty,
  PhishingKind,
} from '../entities/phishing-sample.entity';

/** Sinais que o jogo conhece (os mesmos códigos das amostras já cadastradas). */
export const SINAIS_PHISHING = [
  'url',
  'sender',
  'urgency',
  'reward',
  'spelling',
];

export class PerguntaDto {
  @IsInt()
  @Min(1)
  challenge_id: number;

  @IsString()
  @Length(5, 500)
  text: string;

  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(6)
  @IsString({ each: true })
  @Length(1, 120, { each: true })
  options: string[];

  @IsInt()
  @Min(0)
  @Max(5)
  correct_index: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  explanation?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  order?: number;
}

export class ConteudoPhishingDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  sender?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  subject?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  url?: string;

  @IsString()
  @Length(5, 600)
  body: string;
}

export class AmostraPhishingDto {
  @IsEnum(PhishingKind)
  kind: PhishingKind;

  @ValidateNested()
  @Type(() => ConteudoPhishingDto)
  content: ConteudoPhishingDto;

  @IsBoolean()
  is_phishing: boolean;

  @IsArray()
  @ArrayMaxSize(10)
  @IsIn(SINAIS_PHISHING, { each: true })
  signals: string[];

  @IsString()
  @Length(5, 500)
  explanation: string;

  @IsEnum(PhishingDifficulty)
  difficulty: PhishingDifficulty;

  @IsBoolean()
  active: boolean;
}

export class ItemDadosDto {
  @IsString()
  @Length(2, 120)
  label: string;

  @IsEnum(DataLevel)
  correct_level: DataLevel;

  @IsString()
  @Length(5, 500)
  explanation: string;

  @IsBoolean()
  active: boolean;
}
