import {
  IsArray,
  Max,
  IsInt,
  IsOptional,
  IsString,
  IsBoolean,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
  ArrayMaxSize,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  PALAVRA_MAX_ATTEMPTS,
  PALAVRA_WORD_LENGTH,
  normalizePalavraWord,
} from '../games/palavra-words';
export class StartRunParamsDto {
  @IsString()
  @MaxLength(40)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'slug deve conter apenas letras minusculas, numeros e hifens.',
  })
  slug: string;
}
export class QuizAnswerDto {
  @IsInt()
  questionId: number;
  @IsInt()
  @Min(0)
  selectedIndex: number;
}
export class PhishingAnswerDto {
  @IsInt()
  sampleId: number;
  @IsOptional()
  @IsBoolean()
  report?: boolean;
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(10)
  signals?: string[];
}
export class DataAnswerDto {
  @IsInt()
  itemId: number;
  @IsString()
  level: string;
}
export class SubmitRunDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => QuizAnswerDto)
  quizAnswers?: QuizAnswerDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PhishingAnswerDto)
  phishingAnswers?: PhishingAnswerDto[];
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => DataAnswerDto)
  dataAnswers?: DataAnswerDto[];
}
/** Normaliza acentos e caixa antes de validar; textos longos nem chegam a ser normalizados. */
function normalizeGuess({ value }: { value: unknown }): unknown {
  return typeof value === 'string' && value.length <= 32
    ? normalizePalavraWord(value)
    : value;
}
export class PalavraGuessDto {
  @Transform(normalizeGuess)
  @IsString()
  @MaxLength(PALAVRA_WORD_LENGTH)
  @Matches(new RegExp(`^[A-Z]{${PALAVRA_WORD_LENGTH}}$`), {
    message: `guess deve ter ${PALAVRA_WORD_LENGTH} letras, sem números ou símbolos.`,
  })
  guess: string;
  /** Índice da tentativa (0 a 5) que o aluno está enviando; protege reenvio e ordem. */
  @IsInt()
  @Min(0)
  @Max(PALAVRA_MAX_ATTEMPTS - 1)
  attempt: number;
}
