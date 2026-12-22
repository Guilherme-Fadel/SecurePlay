/** Regras de exibição do modo ao vivo, sem React (testadas em scripts/test-ao-vivo.cjs). */

export const LETRAS = ['A', 'B', 'C', 'D', 'E', 'F'];
export const CODIGO_DIGITOS = 6;
export const CHAVE_CODIGO = 'secureplay:ao-vivo:codigo';

/** Só dígitos, no máximo 6 (o teclado do celular às vezes manda espaço ou traço). */
export function limparCodigo(valor: string): string {
  return valor.replace(/\D/g, '').slice(0, CODIGO_DIGITOS);
}

export function codigoCompleto(valor: string): boolean {
  return /^\d{6}$/.test(valor);
}

/** Código grande no projetor: `482 913`. */
export function codigoEspacado(codigo: string): string {
  return codigoCompleto(codigo) ? `${codigo.slice(0, 3)} ${codigo.slice(3)}` : codigo;
}

export function segundosDe(ms: number): number {
  return Math.ceil(Math.max(0, ms) / 1000);
}

/** Barra de distribuição: percentual da maior resposta = 100%. */
export function larguraDaBarra(valor: number, distribuicao: number[]): number {
  const maior = Math.max(0, ...distribuicao);
  return maior > 0 ? Math.round((valor / maior) * 100) : 0;
}

export function rotuloDaPosicao(posicao: number | null, participantes: number): string {
  if (posicao === null) return 'Sem posição ainda';
  return `${posicao}º lugar de ${participantes}`;
}

export function textoDePontos(pontos: number): string {
  return `${pontos.toLocaleString('pt-BR')} ${pontos === 1 ? 'ponto' : 'pontos'}`;
}

/** Feedback do aluno depois que a pergunta fecha: sempre positivo. */
export function feedbackDoAluno(resultado: { acertei: boolean; alternativa: number | null; pontos: number } | null): { titulo: string; texto: string; tom: 'acerto' | 'erro' | 'sem-resposta' } | null {
  if (!resultado) return null;
  if (resultado.acertei)
    return { titulo: 'Acertou!', texto: `Você ganhou ${textoDePontos(resultado.pontos)}. Mandou bem!`, tom: 'acerto' };
  if (resultado.alternativa === null)
    return { titulo: 'O tempo acabou', texto: 'Sem problema! O importante é participar com a turma.', tom: 'sem-resposta' };
  return { titulo: 'Quase!', texto: 'Essa não era a certa, mas errar também ensina. Você está indo bem!', tom: 'erro' };
}

/** Mensagem final para o aluno, conforme a posição. */
export function mensagemFinal(posicao: number | null): string {
  if (posicao === 1) return 'Você ficou em primeiro lugar! Que show!';
  if (posicao !== null && posicao <= 3) return 'Você ficou no pódio! Parabéns!';
  return 'Obrigado por jogar com a turma! Cada pergunta é um passo a mais.';
}

/** Volta da tela de apresentação: só caminhos internos do console. */
export function voltaSegura(valor: string | null): string | null {
  if (!valor) return null;
  return /^\/admin(?:\/[\w-]+)*\/?$/.test(valor) ? valor : null;
}

export function percentualDeAcerto(acertos: number, respostas: number): number {
  return respostas > 0 ? Math.round((acertos / respostas) * 100) : 0;
}

export type FonteAoVivo = 'aula' | 'banco';

/** Valor do select de fonte: `aula:12` ou `banco:3`. */
export function valorDaFonte(fonte: FonteAoVivo, id: number): string {
  return `${fonte}:${id}`;
}

export function lerFonte(valor: string): { fonte: FonteAoVivo; fonte_id: number } | null {
  const match = /^(aula|banco):([1-9]\d*)$/.exec(valor);
  return match ? { fonte: match[1] as FonteAoVivo, fonte_id: Number(match[2]) } : null;
}

/** Quantidades oferecidas no select: de 1 até o que a fonte tem (teto de 15). */
export function quantidadesPossiveis(disponiveis: number, maximo: number): number[] {
  const teto = Math.max(0, Math.min(disponiveis, maximo));
  return Array.from({ length: teto }, (_, indice) => indice + 1);
}

const FASES: Record<string, string> = {
  lobby: 'Esperando alunos',
  pergunta: 'Pergunta aberta',
  resultado: 'Resposta na tela',
  placar: 'Placar na tela',
  encerrada: 'Encerrada',
};

export function rotuloDaFase(fase: string): string {
  return FASES[fase] ?? 'Em andamento';
}

/** Apresentação da sala no console, com a volta para a aba da turma. */
export function rotaDaApresentacao(salaId: string, volta: string): string {
  return `/admin/ao-vivo/${encodeURIComponent(salaId)}?volta=${encodeURIComponent(volta)}`;
}
