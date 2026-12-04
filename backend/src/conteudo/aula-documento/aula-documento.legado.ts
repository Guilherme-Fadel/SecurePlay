import {
  AULA_DOCUMENTO_LIMITES as L,
  AULA_DOCUMENTO_SCHEMA,
  type AulaDocumento,
  type BlocoAula,
  type EtapaAula,
  type PapelEtapa,
  type PerguntaQuiz,
} from './aula-documento.contrato';
import { chaveArquivoValida } from './aula-documento.coletor';

/**
 * Conversão das aulas antigas (`pages`/`content_url`) para o documento em blocos.
 * Função pura: o script `scripts/migrar-aulas-blocos.ts` lê o banco, chama esta
 * conversão, valida com `validarDocumento` e grava. Nada é inventado: todo texto sai
 * da própria aula; mídia só entra se for chave S3 desta aula.
 */

export interface AulaLegada {
  id: number;
  title: string;
  type: 'texto' | 'video' | 'quadrinho';
  content_url: string | null;
  pages: unknown;
  duration: number | null;
}

export interface QuizLegado {
  id: number;
  text: string;
  options: unknown;
  correct_index: number;
  explicacao: string | null;
  chave: string | null;
  order: number;
}

export interface ConversaoLegado {
  documento: AulaDocumento;
  /** Chave que cada linha de `aula_quiz` passa a ter (mantém o id da linha na publicação). */
  chavesQuiz: { id: number; chave: string }[];
  /** O que não pôde ser trazido (mídia externa, páginas vazias). */
  avisos: string[];
}

/* ---------- Texto: mesmo padrão do player antigo (lessonSteps.ts) ---------- */

const PADRAO_PILOTO: ReadonlyArray<{
  papel: Exclude<PapelEtapa, 'livre'>;
  rotulo: string;
  titulo: RegExp;
}> = [
  { papel: 'entenda', rotulo: 'Entenda', titulo: /^entenda\b/i },
  { papel: 'situacao', rotulo: 'Situação', titulo: /^situa[çc][ãa]o\b/i },
  { papel: 'como_agir', rotulo: 'Como agir', titulo: /^como agir\b/i },
  { papel: 'reflita', rotulo: 'Reflita', titulo: /\breflit[ae]\b/i },
];
const OBJETIVO = /^objetivo\s*:\s*/i;
const ALERTA = /^sinal de alerta\s*:\s*/i;
const ID_PAPEL: Record<PapelEtapa, string> = {
  entenda: 'entenda',
  situacao: 'situacao',
  como_agir: 'como-agir',
  reflita: 'reflita',
  livre: 'pagina',
};

export function paragrafos(pagina: unknown): string[] {
  if (typeof pagina !== 'string') return [];
  return pagina
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n/)
    .map((parte) => parte.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean);
}

const pareceTitulo = (t: string) =>
  t.length <= L.tituloEtapa && !/[.!?:;]$/.test(t);
const maiuscula = (t: string) =>
  t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1);
const corta = (t: string, max: number) =>
  t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;

/** Junta parágrafos seguidos num bloco de texto, sem passar do limite. */
function blocosDeTexto(paras: string[], prefixo: string): BlocoAula[] {
  const blocos: BlocoAula[] = [];
  let atual: string[] = [];
  const fecha = () => {
    if (!atual.length) return;
    blocos.push({
      id: `${prefixo}-${blocos.length + 1}`,
      tipo: 'texto',
      texto: atual.join('\n\n'),
    });
    atual = [];
  };
  for (const p of paras) {
    for (let i = 0; i < p.length; i += L.texto) {
      const trecho = p.slice(i, i + L.texto);
      if ([...atual, trecho].join('\n\n').length > L.texto) fecha();
      atual.push(trecho);
    }
  }
  fecha();
  return blocos;
}

/** Frase de destaque; se passar do limite, vira texto comum para não perder nada. */
function destaque(
  tipo: 'objetivo' | 'alerta' | 'pergunta',
  texto: string,
  id: string,
): BlocoAula {
  return texto.length <= L.frase
    ? { id, tipo, texto }
    : { id, tipo: 'texto', texto };
}

function blocosDaEtapa(papel: PapelEtapa, id: string, corpo: string[]) {
  const blocos: BlocoAula[] = [];
  let soltos: string[] = [];
  const despeja = () => {
    blocos.push(...blocosDeTexto(soltos, `${id}-texto-${blocos.length + 1}`));
    soltos = [];
  };
  corpo.forEach((p, i) => {
    const objetivo = papel === 'entenda' && OBJETIVO.test(p);
    const alerta = papel === 'situacao' && ALERTA.test(p);
    const pergunta =
      papel === 'reflita' && i === corpo.length - 1 && i > 0 && p.endsWith('?');
    if (!objetivo && !alerta && !pergunta) {
      soltos.push(p);
      return;
    }
    const resto = maiuscula(p.replace(objetivo ? OBJETIVO : ALERTA, '').trim());
    if (!resto) {
      soltos.push(p);
      return;
    }
    despeja();
    const tipo = objetivo ? 'objetivo' : alerta ? 'alerta' : 'pergunta';
    blocos.push(destaque(tipo, pergunta ? p : resto, `${id}-${tipo}`));
  });
  despeja();
  return blocos;
}

function etapasDoPiloto(paginas: string[]): EtapaAula[] | null {
  if (paginas.length !== PADRAO_PILOTO.length) return null;
  const etapas: EtapaAula[] = [];
  for (const [i, padrao] of PADRAO_PILOTO.entries()) {
    const [titulo, ...corpo] = paragrafos(paginas[i]);
    if (
      !titulo ||
      !corpo.length ||
      !pareceTitulo(titulo) ||
      !padrao.titulo.test(titulo)
    )
      return null;
    const id = ID_PAPEL[padrao.papel];
    etapas.push({
      id,
      papel: padrao.papel,
      rotulo: padrao.rotulo,
      titulo,
      blocos: blocosDaEtapa(padrao.papel, id, corpo),
    });
  }
  return etapas;
}

function etapasDeTexto(paginas: string[]): EtapaAula[] {
  return (
    etapasDoPiloto(paginas) ??
    paginas.map((pagina, i) => {
      const id = `pagina-${i + 1}`;
      return {
        id,
        papel: 'livre' as const,
        rotulo: `Página ${i + 1}`,
        titulo: `Página ${i + 1}`,
        blocos: blocosDeTexto(paragrafos(pagina), `${id}-texto`),
      };
    })
  );
}

/* ---------- Mídia ---------- */

function etapaDeVideo(aula: AulaLegada, avisos: string[]): EtapaAula {
  const url = aula.content_url?.trim() || null;
  const valida = url && chaveArquivoValida(url, aula.id, 'video') ? url : null;
  if (url && !valida)
    avisos.push(
      `Vídeo fora do bucket da aula não foi trazido: ${corta(url, 120)}`,
    );
  if (!url) avisos.push('Aula de vídeo sem vídeo enviado');
  const segundos = Math.max((aula.duration ?? 0) * 60, 60);
  return {
    id: 'assista',
    papel: 'entenda',
    rotulo: 'Assista',
    titulo: corta(aula.title, L.tituloEtapa),
    blocos: [
      {
        id: 'video',
        tipo: 'video',
        arquivo: valida,
        duracao_s: Math.min(segundos, L.videoDuracaoMaxS),
        obrigatorio: true,
        legenda: '',
      },
    ],
  };
}

function etapaDeQuadrinho(
  aula: AulaLegada,
  paginas: string[],
  avisos: string[],
): EtapaAula {
  const usadas = paginas.slice(0, L.paginasQuadrinho);
  if (paginas.length > usadas.length)
    avisos.push(
      `Quadrinho com ${paginas.length} páginas: só as ${usadas.length} primeiras foram trazidas`,
    );
  if (!usadas.length) avisos.push('Quadrinho sem páginas enviadas');
  return {
    id: 'quadrinho',
    papel: 'entenda',
    rotulo: 'Quadrinho',
    titulo: corta(aula.title, L.tituloEtapa),
    blocos: [
      {
        id: 'quadrinho-paginas',
        tipo: 'quadrinho',
        paginas: usadas.map((chave, i) => {
          const valida = chaveArquivoValida(chave, aula.id, 'imagem');
          if (!valida)
            avisos.push(
              `Página ${i + 1} fora do bucket da aula não foi trazida`,
            );
          return {
            arquivo: valida ? chave : null,
            alt: `Página ${i + 1} do quadrinho`,
          };
        }),
      },
    ],
  };
}

/* ---------- Quiz ---------- */

function quizDaAula(quiz: QuizLegado[], usados: Set<string>) {
  const perguntas: PerguntaQuiz[] = [];
  const chaves: { id: number; chave: string }[] = [];
  const ordenado = [...quiz].sort((a, b) => a.order - b.order || a.id - b.id);
  for (const [i, q] of ordenado.entries()) {
    let id = q.chave && !usados.has(q.chave) ? q.chave : `q${i + 1}`;
    for (let n = 2; usados.has(id); n += 1) id = `q${i + 1}-${n}`;
    usados.add(id);
    chaves.push({ id: q.id, chave: id });
    perguntas.push({
      id,
      pergunta: q.text,
      alternativas: Array.isArray(q.options) ? q.options.map(String) : [],
      correta: q.correct_index,
      explicacao: q.explicacao ?? '',
    });
  }
  return { perguntas, chaves };
}

/** Documento em blocos equivalente à aula antiga. Valide o resultado antes de gravar. */
export function converterAulaLegada(
  aula: AulaLegada,
  quiz: QuizLegado[],
): ConversaoLegado {
  const avisos: string[] = [];
  const paginas = Array.isArray(aula.pages)
    ? aula.pages.filter(
        (p): p is string => typeof p === 'string' && p.trim() !== '',
      )
    : [];
  let etapas: EtapaAula[];
  if (aula.type === 'video') etapas = [etapaDeVideo(aula, avisos)];
  else if (aula.type === 'quadrinho')
    etapas = [etapaDeQuadrinho(aula, paginas, avisos)];
  else {
    etapas = etapasDeTexto(paginas).slice(0, L.etapas);
    if (!paginas.length) avisos.push('Aula de leitura sem páginas');
    if (paginas.length > L.etapas)
      avisos.push(
        `Leitura com ${paginas.length} páginas: só as ${L.etapas} primeiras foram trazidas`,
      );
  }
  const usados = new Set<string>();
  for (const e of etapas) {
    usados.add(e.id);
    e.blocos.forEach((b) => usados.add(b.id));
  }
  const { perguntas, chaves } = quizDaAula(quiz, usados);
  return {
    documento: { schema: AULA_DOCUMENTO_SCHEMA, etapas, quiz: perguntas },
    chavesQuiz: chaves,
    avisos,
  };
}
