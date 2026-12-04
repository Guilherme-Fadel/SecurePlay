import {
  AULA_DOCUMENTO_LIMITES as L,
  AULA_DOCUMENTO_SCHEMA,
  EXPRESSOES_PERSONAGEM,
  PAPEIS_ETAPA,
  TIPOS_BLOCO,
  type BlocoAula,
  type EtapaAula,
  type PaginaQuadrinho,
  type PerguntaQuiz,
} from './aula-documento.contrato';
import {
  Coletor,
  type ContextoValidacao,
  type ResultadoValidacao,
} from './aula-documento.coletor';

export {
  chaveArquivoValida,
  type ContextoValidacao,
  type ErroDocumento,
  type ResultadoValidacao,
} from './aula-documento.coletor';
export { pendenciasPublicacao } from './aula-documento.publicacao';

const CHAVES_BLOCO: Record<BlocoAula['tipo'], readonly string[]> = {
  texto: ['id', 'tipo', 'texto'],
  objetivo: ['id', 'tipo', 'texto'],
  alerta: ['id', 'tipo', 'texto'],
  pergunta: ['id', 'tipo', 'texto'],
  imagem: ['id', 'tipo', 'arquivo', 'alt', 'legenda'],
  quadrinho: ['id', 'tipo', 'paginas'],
  video: ['id', 'tipo', 'arquivo', 'duracao_s', 'obrigatorio', 'legenda'],
  personagem: ['id', 'tipo', 'expressao', 'fala'],
};

function validarPaginas(
  c: Coletor,
  valor: unknown,
  caminho: string,
): PaginaQuadrinho[] {
  const paginas: PaginaQuadrinho[] = [];
  c.lista(valor, `${caminho}.paginas`, L.paginasQuadrinho).forEach(
    (pagina, i) => {
      const cp = `${caminho}.paginas[${i}]`;
      const p = c.objeto(pagina, cp, ['arquivo', 'alt']);
      if (!p) return;
      paginas.push({
        arquivo: c.arquivo(p.arquivo, `${cp}.arquivo`, 'imagem'),
        alt: c.texto(p.alt, `${cp}.alt`, L.textoAlternativo),
      });
    },
  );
  return paginas;
}

function validarBloco(
  c: Coletor,
  valor: unknown,
  caminho: string,
): BlocoAula | null {
  const tipoBruto = (valor as { tipo?: unknown } | null)?.tipo;
  if (
    typeof tipoBruto !== 'string' ||
    !TIPOS_BLOCO.includes(tipoBruto as never)
  ) {
    c.erro(`${caminho}.tipo`, 'Tipo de bloco desconhecido');
    return null;
  }
  const tipo = tipoBruto as BlocoAula['tipo'];
  const b = c.objeto(valor, caminho, CHAVES_BLOCO[tipo]);
  if (!b) return null;
  const id = c.id(b.id, `${caminho}.id`);

  switch (tipo) {
    case 'texto':
      return {
        id,
        tipo,
        texto: c.texto(b.texto, `${caminho}.texto`, L.texto, true),
      };
    case 'objetivo':
    case 'alerta':
    case 'pergunta':
      return { id, tipo, texto: c.texto(b.texto, `${caminho}.texto`, L.frase) };
    case 'imagem':
      return {
        id,
        tipo,
        arquivo: c.arquivo(b.arquivo, `${caminho}.arquivo`, 'imagem'),
        alt: c.texto(b.alt, `${caminho}.alt`, L.textoAlternativo),
        legenda: c.texto(b.legenda, `${caminho}.legenda`, L.legenda),
      };
    case 'quadrinho':
      return { id, tipo, paginas: validarPaginas(c, b.paginas, caminho) };
    case 'video':
      return {
        id,
        tipo,
        arquivo: c.arquivo(b.arquivo, `${caminho}.arquivo`, 'video'),
        duracao_s:
          b.duracao_s === undefined
            ? 0
            : c.inteiro(
                b.duracao_s,
                `${caminho}.duracao_s`,
                0,
                L.videoDuracaoMaxS,
              ),
        obrigatorio: c.booleano(b.obrigatorio, `${caminho}.obrigatorio`, true),
        legenda: c.texto(b.legenda, `${caminho}.legenda`, L.legenda),
      };
    case 'personagem':
      return {
        id,
        tipo,
        expressao: c.opcao(
          b.expressao,
          `${caminho}.expressao`,
          EXPRESSOES_PERSONAGEM,
        ),
        fala: c.texto(b.fala, `${caminho}.fala`, L.fala),
      };
  }
}

function validarEtapa(
  c: Coletor,
  valor: unknown,
  caminho: string,
): EtapaAula | null {
  const e = c.objeto(valor, caminho, [
    'id',
    'papel',
    'rotulo',
    'titulo',
    'blocos',
  ]);
  if (!e) return null;
  const blocos: BlocoAula[] = [];
  c.lista(e.blocos, `${caminho}.blocos`, L.blocosPorEtapa).forEach(
    (bloco, i) => {
      if (c.cheio) return;
      const validado = validarBloco(c, bloco, `${caminho}.blocos[${i}]`);
      if (validado) blocos.push(validado);
    },
  );
  return {
    id: c.id(e.id, `${caminho}.id`),
    papel: c.opcao(e.papel, `${caminho}.papel`, PAPEIS_ETAPA),
    rotulo: c.texto(e.rotulo, `${caminho}.rotulo`, L.rotuloEtapa),
    titulo: c.texto(e.titulo, `${caminho}.titulo`, L.tituloEtapa),
    blocos,
  };
}

function validarPergunta(
  c: Coletor,
  valor: unknown,
  caminho: string,
): PerguntaQuiz | null {
  const q = c.objeto(valor, caminho, [
    'id',
    'pergunta',
    'alternativas',
    'correta',
    'explicacao',
  ]);
  if (!q) return null;
  const alternativas = c
    .lista(
      q.alternativas,
      `${caminho}.alternativas`,
      L.alternativasMax,
      L.alternativasMin,
    )
    .map((alt, i) =>
      c.texto(alt, `${caminho}.alternativas[${i}]`, L.alternativa),
    );
  return {
    id: c.id(q.id, `${caminho}.id`),
    pergunta: c.texto(q.pergunta, `${caminho}.pergunta`, L.pergunta),
    alternativas,
    correta: c.inteiro(
      q.correta,
      `${caminho}.correta`,
      0,
      Math.max(0, alternativas.length - 1),
    ),
    explicacao: c.texto(q.explicacao, `${caminho}.explicacao`, L.explicacao),
  };
}

/**
 * Valida e normaliza um documento vindo do cliente. Vale para rascunho: campos podem
 * estar vazios, mas tudo que existe precisa ser seguro e ter o formato certo.
 * O documento devolvido é reconstruído campo a campo; nada do objeto de entrada é reaproveitado.
 */
export function validarDocumento(
  entrada: unknown,
  contexto: ContextoValidacao,
): ResultadoValidacao {
  let bytes: number;
  try {
    bytes = Buffer.byteLength(JSON.stringify(entrada) ?? '', 'utf8');
  } catch {
    return {
      ok: false,
      erros: [{ caminho: '', mensagem: 'Documento inválido' }],
    };
  }
  if (bytes > L.documentoBytes) {
    return {
      ok: false,
      erros: [
        {
          caminho: '',
          mensagem: `Documento maior que ${L.documentoBytes / 1024} KB`,
        },
      ],
    };
  }

  const c = new Coletor(contexto.aulaId);
  const raiz = c.objeto(entrada, 'documento', ['schema', 'etapas', 'quiz']);
  if (!raiz) return { ok: false, erros: c.erros };
  if (raiz.schema !== AULA_DOCUMENTO_SCHEMA) {
    c.erro(
      'schema',
      `Versão do formato não suportada (esperado ${AULA_DOCUMENTO_SCHEMA})`,
    );
  }

  const etapas: EtapaAula[] = [];
  c.lista(raiz.etapas, 'etapas', L.etapas).forEach((etapa, i) => {
    if (c.cheio) return;
    const validada = validarEtapa(c, etapa, `etapas[${i}]`);
    if (validada) etapas.push(validada);
  });

  const quiz: PerguntaQuiz[] = [];
  c.lista(raiz.quiz ?? [], 'quiz', L.quizPerguntas).forEach((pergunta, i) => {
    if (c.cheio) return;
    const validada = validarPergunta(c, pergunta, `quiz[${i}]`);
    if (validada) quiz.push(validada);
  });

  if (c.erros.length) return { ok: false, erros: c.erros };
  return {
    ok: true,
    documento: { schema: AULA_DOCUMENTO_SCHEMA, etapas, quiz },
  };
}
