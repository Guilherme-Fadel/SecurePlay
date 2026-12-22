/** Erro com mensagem segura para mostrar no cliente do socket. */
export class AoVivoErro extends Error {}

export const SALA_NAO_ENCONTRADA =
  'Não encontramos essa sala. Confira o código com o professor.';
export const MUITAS_TENTATIVAS =
  'Muitas tentativas seguidas. Espere um minutinho e tente de novo.';
export const SALA_CHEIA = 'A sala já está cheia.';
export const SALA_ABERTA_NA_TURMA =
  'A turma já tem uma sala ao vivo aberta. Retome ou encerre essa sala.';
export const SALA_DO_PROFESSOR_NAO_ENCONTRADA = 'Sala não encontrada';
export const PERGUNTA_FECHADA = 'Esta pergunta já fechou';
