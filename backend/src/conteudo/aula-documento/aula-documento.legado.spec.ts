import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { converterAulaLegada, type QuizLegado } from './aula-documento.legado';
import { validarDocumento } from './aula-documento.validador';
import { pendenciasPublicacao } from './aula-documento.publicacao';

interface AulaPiloto {
  title: string;
  pages: string[];
  quiz: { text: string; options: string[]; correctIndex: number }[];
}

const piloto = JSON.parse(
  readFileSync(
    join(__dirname, '../../../scripts/data/pilot-lessons-2026.json'),
    'utf8',
  ),
) as { lessons: AulaPiloto[] };

const quizDe = (aula: AulaPiloto): QuizLegado[] =>
  aula.quiz.map((q, i) => ({
    id: 100 + i,
    text: q.text,
    options: q.options,
    correct_index: q.correctIndex,
    explicacao: null,
    chave: null,
    order: i + 1,
  }));

describe('conversão das aulas antigas', () => {
  it('as 24 aulas do piloto viram documentos válidos e prontos para publicar', () => {
    piloto.lessons.forEach((aula, i) => {
      const id = 500 + i;
      const { documento, avisos } = converterAulaLegada(
        {
          id,
          title: aula.title,
          type: 'texto',
          content_url: null,
          pages: aula.pages,
          duration: 3,
        },
        quizDe(aula),
      );
      const r = validarDocumento(documento, { aulaId: id });
      expect(r.ok ? [] : r.erros).toEqual([]);
      expect(pendenciasPublicacao(documento)).toEqual([]);
      expect(avisos).toEqual([]);
      expect(documento.etapas.map((e) => e.papel)).toEqual([
        'entenda',
        'situacao',
        'como_agir',
        'reflita',
      ]);
      expect(documento.quiz).toHaveLength(aula.quiz.length);
    });
  });

  it('mantém os destaques do piloto (objetivo, alerta e pergunta)', () => {
    const aula = piloto.lessons[0];
    const { documento, chavesQuiz } = converterAulaLegada(
      {
        id: 9,
        title: aula.title,
        type: 'texto',
        content_url: null,
        pages: aula.pages,
        duration: 3,
      },
      quizDe(aula),
    );
    const tipos = documento.etapas.map((e) => e.blocos.map((b) => b.tipo));
    expect(tipos[0]).toContain('objetivo');
    expect(tipos[1]).toContain('alerta');
    expect(tipos[3][tipos[3].length - 1]).toBe('pergunta');
    expect(documento.etapas[0].titulo).toBe('Entenda o tema');
    expect(chavesQuiz).toEqual([
      { id: 100, chave: 'q1' },
      { id: 101, chave: 'q2' },
      { id: 102, chave: 'q3' },
    ]);
  });

  it('páginas fora do padrão viram etapas livres com o texto inteiro', () => {
    const { documento } = converterAulaLegada(
      {
        id: 3,
        title: 'Livre',
        type: 'texto',
        content_url: null,
        pages: ['Primeiro parágrafo.\n\nSegundo.', 'Outra página'],
        duration: 2,
      },
      [],
    );
    expect(documento.etapas).toMatchObject([
      {
        papel: 'livre',
        rotulo: 'Página 1',
        blocos: [{ tipo: 'texto', texto: 'Primeiro parágrafo.\n\nSegundo.' }],
      },
      { papel: 'livre', rotulo: 'Página 2' },
    ]);
    expect(validarDocumento(documento, { aulaId: 3 }).ok).toBe(true);
  });

  it('vídeo do bucket da aula entra; URL externa fica de fora com aviso', () => {
    const base = {
      id: 44,
      title: 'Por que atualizar?',
      type: 'video' as const,
      pages: null,
      duration: 7,
    };
    const doBucket = converterAulaLegada(
      { ...base, content_url: 'modulos/9/aulas/44/video.mp4' },
      [],
    );
    expect(doBucket.documento.etapas[0].blocos[0]).toMatchObject({
      tipo: 'video',
      arquivo: 'modulos/9/aulas/44/video.mp4',
      duracao_s: 420,
      obrigatorio: true,
    });
    expect(doBucket.avisos).toEqual([]);

    const externo = converterAulaLegada(
      { ...base, content_url: 'https://www.w3schools.com/tags/mov_bbb.mp4' },
      [],
    );
    expect(externo.documento.etapas[0].blocos[0]).toMatchObject({
      arquivo: null,
    });
    expect(externo.avisos[0]).toMatch(/fora do bucket/);
    expect(validarDocumento(externo.documento, { aulaId: 44 }).ok).toBe(true);
    expect(pendenciasPublicacao(externo.documento)).not.toEqual([]);
  });

  it('quadrinho leva as páginas do bucket, com texto alternativo', () => {
    const { documento, avisos } = converterAulaLegada(
      {
        id: 35,
        title: 'Senha e segredo',
        type: 'quadrinho',
        content_url: null,
        pages: [
          'modulos/7/aulas/35/pages/1.png',
          'modulos/7/aulas/36/pages/2.png',
        ],
        duration: 6,
      },
      [],
    );
    expect(documento.etapas[0].blocos[0]).toEqual({
      id: 'quadrinho-paginas',
      tipo: 'quadrinho',
      paginas: [
        {
          arquivo: 'modulos/7/aulas/35/pages/1.png',
          alt: 'Página 1 do quadrinho',
        },
        { arquivo: null, alt: 'Página 2 do quadrinho' },
      ],
    });
    expect(avisos).toEqual(['Página 2 fora do bucket da aula não foi trazida']);
  });

  it('texto com HTML continua sendo recusado pelo validador', () => {
    const { documento } = converterAulaLegada(
      {
        id: 4,
        title: 'X',
        type: 'texto',
        content_url: null,
        pages: ['<script>alert(1)</script>'],
        duration: 1,
      },
      [],
    );
    expect(validarDocumento(documento, { aulaId: 4 }).ok).toBe(false);
  });
});
