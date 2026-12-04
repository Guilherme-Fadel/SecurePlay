import type {
  AulaDocumento,
  BlocoAula,
  PerguntaQuiz,
} from './aula-documento.contrato';
import type { ErroDocumento } from './aula-documento.coletor';

type Falta = (caminho: string, mensagem: string) => void;

function pendenciasBloco(bloco: BlocoAula, cb: string, falta: Falta) {
  switch (bloco.tipo) {
    case 'texto':
    case 'objetivo':
    case 'alerta':
    case 'pergunta':
      if (!bloco.texto) falta(`${cb}.texto`, 'Bloco sem texto');
      return;
    case 'imagem':
      if (!bloco.arquivo) falta(`${cb}.arquivo`, 'Imagem não enviada');
      if (!bloco.alt) falta(`${cb}.alt`, 'Imagem sem texto alternativo');
      return;
    case 'quadrinho':
      if (!bloco.paginas.length)
        falta(`${cb}.paginas`, 'Quadrinho sem páginas');
      bloco.paginas.forEach((pagina, k) => {
        const cp = `${cb}.paginas[${k}]`;
        if (!pagina.arquivo) falta(`${cp}.arquivo`, 'Página não enviada');
        if (!pagina.alt) falta(`${cp}.alt`, 'Página sem texto alternativo');
      });
      return;
    case 'video':
      if (!bloco.arquivo) falta(`${cb}.arquivo`, 'Vídeo não enviado');
      if (bloco.duracao_s < 1)
        falta(`${cb}.duracao_s`, 'Informe a duração do vídeo');
      return;
    case 'personagem':
      if (!bloco.fala) falta(`${cb}.fala`, 'Personagem sem fala');
  }
}

function pendenciasPergunta(q: PerguntaQuiz, cq: string, falta: Falta) {
  if (!q.pergunta) falta(`${cq}.pergunta`, 'Pergunta sem texto');
  q.alternativas.forEach((alt, j) => {
    if (!alt) falta(`${cq}.alternativas[${j}]`, 'Alternativa vazia');
  });
  const normalizadas = q.alternativas.map((alt) =>
    alt.toLocaleLowerCase('pt-BR'),
  );
  if (new Set(normalizadas).size !== normalizadas.length) {
    falta(`${cq}.alternativas`, 'Alternativas repetidas');
  }
}

/**
 * O que ainda impede a publicação de um documento já validado.
 * Lista vazia = pode publicar.
 */
export function pendenciasPublicacao(doc: AulaDocumento): ErroDocumento[] {
  const p: ErroDocumento[] = [];
  const falta: Falta = (caminho, mensagem) => p.push({ caminho, mensagem });

  if (!doc.etapas.length)
    falta('etapas', 'A aula precisa de pelo menos uma etapa');
  doc.etapas.forEach((etapa, i) => {
    const ce = `etapas[${i}]`;
    if (!etapa.rotulo) falta(`${ce}.rotulo`, 'Etapa sem rótulo');
    if (!etapa.titulo) falta(`${ce}.titulo`, 'Etapa sem título');
    if (!etapa.blocos.length) falta(`${ce}.blocos`, 'Etapa sem nenhum bloco');
    etapa.blocos.forEach((bloco, j) =>
      pendenciasBloco(bloco, `${ce}.blocos[${j}]`, falta),
    );
  });
  doc.quiz.forEach((q, i) => pendenciasPergunta(q, `quiz[${i}]`, falta));
  return p;
}
