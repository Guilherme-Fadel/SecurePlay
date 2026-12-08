import type { ErroDocumento } from '../aula-documento/aula-documento.coletor';
import type { PlanoAulaDocumento } from './plano-aula.contrato';

/** O mínimo para a turma usar o plano: roteiro com passos nomeados e perguntas preenchidas. */
export function pendenciasPlanoTurma(doc: PlanoAulaDocumento): ErroDocumento[] {
  const pendencias: ErroDocumento[] = [];
  if (!doc.roteiro.length)
    pendencias.push({
      caminho: 'roteiro',
      mensagem: 'Inclua ao menos um passo no roteiro',
    });
  doc.roteiro.forEach((passo, i) => {
    if (!passo.titulo)
      pendencias.push({
        caminho: `roteiro[${i}].titulo`,
        mensagem: 'Dê um título ao passo',
      });
  });
  doc.perguntas.forEach((p, i) => {
    if (!p)
      pendencias.push({
        caminho: `perguntas[${i}]`,
        mensagem: 'Escreva a pergunta ou remova a linha',
      });
  });
  return pendencias;
}

/**
 * A turma não envia arquivos: cada material precisa ser um que já está no plano
 * da SecurePlay ou no plano atual da turma.
 */
export function errosDeMateriais(
  doc: PlanoAulaDocumento,
  fontes: Array<PlanoAulaDocumento | null | undefined>,
): ErroDocumento[] {
  const permitidos = new Set(
    fontes
      .flatMap((f) => f?.materiais ?? [])
      .map((m) => m.arquivo)
      .filter((a): a is string => Boolean(a)),
  );
  return doc.materiais.flatMap((m, i) =>
    m.arquivo && permitidos.has(m.arquivo)
      ? []
      : [
          {
            caminho: `materiais[${i}].arquivo`,
            mensagem: 'Material indisponível para esta turma',
          },
        ],
  );
}

export const dataIso = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  return typeof v === 'string' ? v : null;
};
