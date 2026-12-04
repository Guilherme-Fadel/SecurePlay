import {
  AULA_DOCUMENTO_LIMITES,
  type AulaDocumento,
} from './aula-documento.contrato';
import {
  chaveArquivoValida,
  pendenciasPublicacao,
  validarDocumento,
} from './aula-documento.validador';
import { documentoParaAluno } from './aula-documento.publico';
import {
  etapaMaximaPermitida,
  segundosMinimosAteEtapa,
} from './aula-documento.consumo';

const AULA = 77;
const VIDEO = 'modulos/3/aulas/77/midia/0123456789abcdef01234567.mp4';
const IMAGEM = 'modulos/3/aulas/77/midia/abcdefabcdefabcdefabcdef.webp';

function documentoCompleto(): AulaDocumento {
  return {
    schema: 1,
    etapas: [
      {
        id: 'e1',
        papel: 'entenda',
        rotulo: 'Entenda',
        titulo: 'Entenda o tema',
        blocos: [
          {
            id: 'b1',
            tipo: 'texto',
            texto: 'Phishing é **golpe**.\n\n- Desconfie\n- Confirme',
          },
          {
            id: 'b2',
            tipo: 'video',
            arquivo: VIDEO,
            duracao_s: 60,
            obrigatorio: true,
            legenda: '',
          },
          { id: 'b3', tipo: 'objetivo', texto: 'Reconhecer um link falso' },
        ],
      },
      {
        id: 'e2',
        papel: 'livre',
        rotulo: 'Quadrinho',
        titulo: 'A mensagem',
        blocos: [
          {
            id: 'b4',
            tipo: 'quadrinho',
            paginas: [{ arquivo: IMAGEM, alt: 'Mensagem no celular' }],
          },
          {
            id: 'b5',
            tipo: 'personagem',
            expressao: 'curious',
            fala: 'E agora?',
          },
          {
            id: 'b6',
            tipo: 'imagem',
            arquivo: IMAGEM,
            alt: 'Tela',
            legenda: '',
          },
        ],
      },
    ],
    quiz: [
      {
        id: 'q1',
        pergunta: 'O que fazer?',
        alternativas: ['Clicar', 'Confirmar'],
        correta: 1,
        explicacao: 'Sempre confirme.',
      },
    ],
  };
}

type Solto = {
  etapas: { blocos: Record<string, unknown>[] }[];
  [campo: string]: unknown;
};
const solto = (valor: unknown) => valor as Solto;

const validar = (doc: unknown) => validarDocumento(doc, { aulaId: AULA });
const erros = (doc: unknown) => {
  const r = validar(doc);
  return r.ok ? [] : r.erros;
};
const comBloco = (bloco: unknown) => {
  const doc = documentoCompleto() as unknown as {
    etapas: { blocos: unknown[] }[];
  };
  doc.etapas[0].blocos = [bloco];
  return doc;
};

describe('validarDocumento', () => {
  it('aceita um documento completo e o devolve igual', () => {
    const r = validar(documentoCompleto());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.documento).toEqual(documentoCompleto());
    if (r.ok) expect(pendenciasPublicacao(r.documento)).toEqual([]);
  });

  it('reconstrói o documento: não reaproveita o objeto de entrada', () => {
    const entrada = documentoCompleto();
    const r = validar(entrada);
    expect(r.ok && r.documento).not.toBe(entrada);
    expect(r.ok && r.documento.etapas[0]).not.toBe(entrada.etapas[0]);
  });

  it('recusa campos desconhecidos em qualquer nível', () => {
    const doc = solto(documentoCompleto());
    doc.etapas[0].blocos[0].html = '<b>x</b>';
    doc.extra = 1;
    expect(erros(doc).map((e) => e.caminho)).toEqual(
      expect.arrayContaining(['etapas[0].blocos[0].html', 'documento.extra']),
    );
  });

  it('recusa __proto__ e constructor vindos de JSON', () => {
    const doc: unknown = JSON.parse(
      '{"schema":1,"etapas":[],"quiz":[],"__proto__":{"admin":true},"constructor":{"x":1}}',
    );
    const r = validar(doc);
    expect(r.ok).toBe(false);
    expect(solto({}).admin).toBeUndefined();
  });

  it.each([
    '<script>alert(1)</script>',
    'oi <img src=x onerror=alert(1)>',
    '</p><iframe src="javascript:alert(1)">',
    '<!-- comentário -->',
    '< svg onload=alert(1)>',
    '<?xml version="1.0"?>',
  ])('recusa HTML no texto: %s', (texto) => {
    expect(
      erros(comBloco({ id: 'b1', tipo: 'texto', texto }))[0]?.mensagem,
    ).toMatch(/HTML/);
  });

  it('aceita comparações com < e > que não são tags', () => {
    expect(
      erros(
        comBloco({
          id: 'b1',
          tipo: 'texto',
          texto: 'Se a senha tem < 8 letras, é fraca. 3 > 2.',
        }),
      ),
    ).toEqual([]);
  });

  it('remove controles e caracteres bidi invisíveis, normaliza quebras', () => {
    const texto = 'a‮b\u0000c​d\r\ne\n\n\n\nf\t g';
    const r = validar(comBloco({ id: 'b1', tipo: 'texto', texto }));
    expect(r.ok && solto(r.documento.etapas[0].blocos[0]).texto).toBe(
      'abcd\ne\n\nf  g',
    );
  });

  it('não aceita quebra de linha em campos de uma linha', () => {
    expect(
      erros(comBloco({ id: 'b1', tipo: 'objetivo', texto: 'um\ndois' }))[0]
        .mensagem,
    ).toMatch(/quebra/);
  });

  it('limita tamanho de textos', () => {
    const texto = 'a'.repeat(AULA_DOCUMENTO_LIMITES.texto + 1);
    expect(
      erros(comBloco({ id: 'b1', tipo: 'texto', texto }))[0].mensagem,
    ).toMatch(/No máximo/);
  });

  it('recusa documento grande demais antes de validar', () => {
    const r = validar({
      schema: 1,
      etapas: [],
      quiz: [],
      x: 'a'.repeat(AULA_DOCUMENTO_LIMITES.documentoBytes),
    });
    expect(!r.ok && r.erros[0].mensagem).toMatch(/KB/);
  });

  it('recusa tipo de bloco desconhecido e identificadores inválidos ou repetidos', () => {
    expect(
      erros(comBloco({ id: 'b1', tipo: 'html', conteudo: 'x' }))[0].mensagem,
    ).toMatch(/desconhecido/);
    expect(
      erros(comBloco({ id: 'B 1"', tipo: 'texto', texto: 'x' }))[0].mensagem,
    ).toMatch(/Identificador/);
    const doc = documentoCompleto();
    doc.etapas[1].id = 'e1';
    expect(erros(doc)[0].mensagem).toMatch(/repetido/);
  });

  it.each([
    'https://evil.example/v.mp4',
    'javascript:alert(1)',
    '//evil.example/v.mp4',
    'modulos/3/aulas/78/midia/0123456789abcdef01234567.mp4',
    'modulos/3/aulas/77/../../78/video.mp4',
    'modulos/3/aulas/77/midia/0123456789abcdef01234567.mp4?x=1',
    's3://bucket/modulos/3/aulas/77/video.mp4',
  ])('recusa arquivo que não é chave desta aula: %s', (arquivo) => {
    expect(
      erros(
        comBloco({
          id: 'b1',
          tipo: 'video',
          arquivo,
          duracao_s: 10,
          obrigatorio: true,
          legenda: '',
        }),
      )[0].caminho,
    ).toBe('etapas[0].blocos[0].arquivo');
  });

  it('aceita chaves legadas da própria aula e confere o tipo de arquivo', () => {
    expect(
      chaveArquivoValida('modulos/3/aulas/77/video.mp4', AULA, 'video'),
    ).toBe(true);
    expect(
      chaveArquivoValida('modulos/3/aulas/77/pages/2.png', AULA, 'imagem'),
    ).toBe(true);
    expect(
      chaveArquivoValida('modulos/3/aulas/77/video.mp4', AULA, 'imagem'),
    ).toBe(false);
    expect(chaveArquivoValida(IMAGEM, AULA, 'video')).toBe(false);
  });

  it('valida o quiz: alternativas e índice da correta', () => {
    const doc = documentoCompleto();
    doc.quiz[0].alternativas = ['só uma'];
    doc.quiz[0].correta = 3;
    const caminhos = erros(doc).map((e) => e.caminho);
    expect(caminhos).toEqual(
      expect.arrayContaining(['quiz[0].alternativas', 'quiz[0].correta']),
    );
  });

  it('aceita rascunho incompleto, mas lista o que falta para publicar', () => {
    const r = validar({
      schema: 1,
      etapas: [
        { id: 'e1', papel: 'entenda', rotulo: '', titulo: '', blocos: [] },
        {
          id: 'e2',
          papel: 'livre',
          rotulo: 'x',
          titulo: 'x',
          blocos: [{ id: 'b1', tipo: 'imagem', arquivo: null, alt: '' }],
        },
      ],
      quiz: [{ id: 'q1', pergunta: '', alternativas: ['a', 'A'], correta: 0 }],
    });
    expect(r.ok).toBe(true);
    const pendencias = r.ok
      ? pendenciasPublicacao(r.documento).map((p) => p.caminho)
      : [];
    expect(pendencias).toEqual([
      'etapas[0].rotulo',
      'etapas[0].titulo',
      'etapas[0].blocos',
      'etapas[1].blocos[0].arquivo',
      'etapas[1].blocos[0].alt',
      'quiz[0].pergunta',
      'quiz[0].alternativas',
    ]);
  });

  it('limita a quantidade de erros devolvidos', () => {
    const blocos = Array.from({ length: 30 }, () => ({
      id: 'x',
      tipo: 'texto',
      texto: '<b>',
      y: 1,
    }));
    const r = validar({
      schema: 1,
      etapas: [{ id: 'e1', papel: 'livre', rotulo: 'a', titulo: 'a', blocos }],
      quiz: [],
    });
    expect(!r.ok && r.erros.length).toBe(50);
  });
});

describe('documentoParaAluno', () => {
  it('troca chaves por URLs, tira o quiz e não deixa campos extras passarem', async () => {
    const doc = solto(documentoCompleto());
    doc.etapas[0].blocos[1].segredo = 'x';
    const publico = await documentoParaAluno(
      doc as unknown as AulaDocumento,
      (chave) => Promise.resolve(`https://cdn/${chave}`),
    );
    expect(publico).not.toHaveProperty('quiz');
    const video = solto(publico.etapas[0].blocos[1]);
    expect(video).toEqual({
      id: 'b2',
      tipo: 'video',
      url: `https://cdn/${VIDEO}`,
      duracao_s: 60,
      obrigatorio: true,
      legenda: '',
    });
    expect(JSON.stringify(publico)).not.toContain('correta');
    expect(JSON.stringify(publico)).not.toContain('arquivo');
  });

  it('falha ao assinar vira URL nula', async () => {
    const publico = await documentoParaAluno(documentoCompleto(), () =>
      Promise.reject(new Error('s3 fora')),
    );
    expect(solto(publico.etapas[1].blocos[2]).url).toBeNull();
  });
});

describe('consumo', () => {
  it('acumula o tempo mínimo por etapa', () => {
    // e1: texto 2 + vídeo 60/2 + objetivo 2 = 34; e2: quadrinho 2 + personagem 2 + imagem 2
    expect(segundosMinimosAteEtapa(documentoCompleto())).toEqual([0, 34]);
    expect(etapaMaximaPermitida(documentoCompleto(), 33_000)).toBe(0);
    expect(etapaMaximaPermitida(documentoCompleto(), 34_000)).toBe(1);
  });
});
