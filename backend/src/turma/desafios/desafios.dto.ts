import { IsInt, IsString, Matches, Max, Min } from 'class-validator';
import { PaginacaoDto } from '../dto/listar-turmas.dto';
import { META_MAX, META_MIN } from './desafios-regras';

export class CriarDesafioDto {
  /** Slug do jogo no arcade; conferido no catálogo e nos jogos da escola. */
  @IsString()
  @Matches(/^[a-z0-9-]{1,40}$/)
  game_key: string;

  @IsInt()
  @Min(META_MIN)
  @Max(META_MAX)
  meta: number;

  /** Segunda-feira da semana (`YYYY-MM-DD`, calendário de Brasília). */
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Informe a semana' })
  semana_inicio: string;
}

/** Só a meta, e só antes de a semana começar. */
export class EditarDesafioDto {
  @IsInt()
  @Min(META_MIN)
  @Max(META_MAX)
  meta: number;
}

export class ListarDesafiosDto extends PaginacaoDto {}
