import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { PaginacaoDto } from '../dto/listar-turmas.dto';
import { INSTRUCAO_MAX, TITULO_MAX } from './tarefas-regras';

const aparar = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const COM_FUSO = /(Z|[+-]\d{2}:\d{2})$/;
const MENSAGEM_FUSO = 'Informe a data com fuso horário';

export class CriarTarefaDto {
  @IsIn(['aula', 'jogo'])
  tipo: 'aula' | 'jogo';

  @ValidateIf((dto: CriarTarefaDto) => dto.tipo === 'aula')
  @IsInt()
  @Min(1)
  aula_id?: number;

  /** Slug do jogo no arcade; conferido no catálogo e nos jogos da escola. */
  @ValidateIf((dto: CriarTarefaDto) => dto.tipo === 'jogo')
  @IsString()
  @Matches(/^[a-z0-9-]{1,40}$/)
  game_key?: string;

  @IsOptional()
  @Transform(aparar)
  @IsString()
  @MaxLength(TITULO_MAX)
  titulo?: string;

  /** Texto puro; a tela mostra como texto, nunca como HTML. */
  @IsOptional()
  @Transform(aparar)
  @IsString()
  @MaxLength(INSTRUCAO_MAX)
  instrucao?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(COM_FUSO, { message: MENSAGEM_FUSO })
  comeca_em?: string;

  @IsISO8601({ strict: true })
  @Matches(COM_FUSO, { message: MENSAGEM_FUSO })
  prazo: string;
}

/** Edição: só prazo e instrução (vazia apaga a instrução). */
export class EditarTarefaDto {
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(COM_FUSO, { message: MENSAGEM_FUSO })
  prazo?: string;

  @IsOptional()
  @Transform(aparar)
  @IsString()
  @MaxLength(INSTRUCAO_MAX)
  instrucao?: string;
}

export const SITUACOES_TAREFA = [
  'em_andamento',
  'encerradas',
  'canceladas',
] as const;
export type SituacaoTarefa = (typeof SITUACOES_TAREFA)[number];

export class ListarTarefasDto extends PaginacaoDto {
  @IsOptional()
  @IsIn(SITUACOES_TAREFA)
  situacao?: SituacaoTarefa;
}
