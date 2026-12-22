import { IsString, Matches } from 'class-validator';
import { MaxUtf8Bytes } from '../../common/validators/max-utf8-bytes.validator';
import { IMPORTACAO_MAX_BYTES } from '../importacao-alunos';

const ARQUIVO_GRANDE =
  'O arquivo passa de 200 KB. Divida a planilha em partes menores.';

/** Conteúdo do CSV como texto; o parse e a validação ficam no servidor. */
export class PreviaImportacaoDto {
  @IsString()
  @MaxUtf8Bytes(IMPORTACAO_MAX_BYTES, { message: ARQUIVO_GRANDE })
  arquivo: string;
}

export class ConfirmarImportacaoDto extends PreviaImportacaoDto {
  @Matches(/^[a-f0-9]{64}$/, { message: 'Gere a prévia antes de confirmar.' })
  assinatura: string;
}
