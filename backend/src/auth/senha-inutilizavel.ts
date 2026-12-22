import { randomBytes } from 'crypto';

/** Hash bcrypt bem formado (`$2a$`, `$2b$` ou `$2y$`, custo e 53 caracteres de sal+hash). */
const HASH_BCRYPT = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

/**
 * Valor para a coluna `password` de conta que ainda não definiu senha (ex.: aluno
 * importado por planilha, que entra pelo link de primeiro acesso). Não é um hash
 * bcrypt, então nenhuma senha confere, e custa microssegundos em vez de um bcrypt
 * por conta. O sufixo aleatório só evita valores iguais entre contas.
 */
export function senhaInutilizavel(): string {
  return `!${randomBytes(24).toString('base64url')}`;
}

/** Só um hash bcrypt bem formado pode conferir com uma senha. */
export function senhaUtilizavel(hash: string | null | undefined): boolean {
  return typeof hash === 'string' && HASH_BCRYPT.test(hash);
}
