/** ER_DUP_ENTRY (1062) do MySQL/TiDB, embrulhado ou não pelo QueryFailedError. */
export function isDuplicateKeyError(error: unknown): boolean {
  const candidate = error as {
    code?: string;
    errno?: number;
    driverError?: { code?: string; errno?: number };
  } | null;
  const code = candidate?.driverError?.code ?? candidate?.code;
  const errno = candidate?.driverError?.errno ?? candidate?.errno;
  return code === 'ER_DUP_ENTRY' || errno === 1062;
}
