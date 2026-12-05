type ErroComCodigo = {
  name?: unknown;
  code?: unknown;
  driverError?: { code?: unknown } | null;
};

function texto(valor: unknown): string | undefined {
  return typeof valor === 'string' && valor.length > 0 ? valor : undefined;
}

/**
 * Nome e código de um erro, sem mensagem, query, parâmetros ou stack: o
 * `QueryFailedError` do TypeORM e a mensagem do MySQL ("Duplicate entry
 * 'fulano@x.com'...") carregam nome, e-mail e outros dados pessoais.
 */
export function descreverErro(exception: unknown): {
  nome: string;
  codigo?: string;
} {
  const erro = (
    typeof exception === 'object' && exception !== null ? exception : {}
  ) as ErroComCodigo;
  return {
    nome: texto(erro.name) ?? 'Error',
    codigo: texto(erro.code) ?? texto(erro.driverError?.code),
  };
}

/** Texto seguro para o log: "QueryFailedError (ER_DUP_ENTRY)". */
export function erroParaLog(exception: unknown): string {
  const { nome, codigo } = descreverErro(exception);
  return codigo ? `${nome} (${codigo})` : nome;
}
