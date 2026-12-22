import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { FAIXAS_ETARIAS } from '../../arcade/nivel/nivel-regras';

/** `null` destrava; 1 a 3 trava. Ausente = não muda. */
const NIVEIS_OU_NULO = [null, 1, 2, 3];

export class SalvarTurmaDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Length(1, 80)
  nome: string;

  @Type(() => Number)
  @IsInt()
  @Min(2020)
  @Max(2100)
  ano_letivo: number;

  /** Faixa etária dos jogos (J8); ausente = mantém (turma nova: 9 a 10 anos). */
  @IsOptional()
  @IsIn(FAIXAS_ETARIAS)
  faixa_etaria?: string;

  /** Nível travado para todos os jogos; `null` = automático. */
  @ValidateIf((_, valor) => valor !== undefined)
  @IsIn(NIVEIS_OU_NULO)
  nivel_jogos?: number | null;
}

/** Travas de nível dos jogos da turma: professor vinculado e gestão no escopo. */
export class NiveisJogosDto {
  @ValidateIf((_, valor) => valor !== undefined)
  @IsIn(NIVEIS_OU_NULO)
  nivel_jogos?: number | null;

  /** { slug: 1 | 2 | 3 | null }; validado no service contra os jogos conhecidos. */
  @IsOptional()
  @IsObject()
  niveis_jogos?: Record<string, unknown>;
}
