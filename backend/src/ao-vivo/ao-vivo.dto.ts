import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { PaginacaoDto } from '../turma/dto/listar-turmas.dto';
import { MAX_PERGUNTAS, TEMPOS_PERMITIDOS } from './ao-vivo-regras';

export class CriarSalaAoVivoDto {
  /** `aula`: quiz de uma aula da jornada; `banco`: tema do banco do Quiz Relâmpago. */
  @IsIn(['aula', 'banco'])
  fonte: 'aula' | 'banco';

  @IsInt()
  @Min(1)
  fonte_id: number;

  @IsOptional()
  @IsIn([...TEMPOS_PERMITIDOS])
  tempo?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_PERGUNTAS)
  quantidade?: number;
}

export class ListarSalasAoVivoDto extends PaginacaoDto {}
