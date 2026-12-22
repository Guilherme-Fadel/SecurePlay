import { BadRequestException } from '@nestjs/common';
import { Coletor } from '../aula-documento/aula-documento.coletor';

/**
 * Regras do alinhamento com a BNCC (R8), sem I/O: validação do catálogo, da
 * marcação nas aulas e a agregação dos relatórios (só números, sem alunos).
 */
export const BNCC_LIMITES = {
  codigo: 20,
  descricao: 600,
  eixo: 100,
  /** Habilidades marcadas por aula ou por plano de aula. */
  porAula: 10,
  anoMin: 1,
  anoMax: 9,
  busca: 80,
  pagina: 50,
} as const;

/** Letras maiúsculas e dígitos; ponto e hífen só no meio (`EF15LP01`, `CG5`, `EM13LGG101`). */
const CODIGO = /^[A-Z0-9](?:[A-Z0-9.-]{0,18}[A-Z0-9])?$/;

export interface DadosHabilidade {
  codigo?: unknown;
  descricao?: unknown;
  eixo?: unknown;
  ano_inicial?: unknown;
  ano_final?: unknown;
  ativo?: unknown;
}

export interface HabilidadeLimpa {
  codigo?: string;
  descricao?: string;
  eixo?: string;
  ano_inicial?: number | null;
  ano_final?: number | null;
  ativo?: boolean;
}

function ano(c: Coletor, valor: unknown, campo: string): number | null {
  if (valor === null || valor === '') return null;
  return c.inteiro(valor, campo, BNCC_LIMITES.anoMin, BNCC_LIMITES.anoMax);
}

/**
 * Limpa os campos enviados (texto simples, sem HTML nem invisíveis; código em
 * maiúsculas). `completo`: criação, com código e descrição obrigatórios.
 * `atual`: anos já gravados, para conferir o intervalo numa edição parcial.
 */
export function limparHabilidade(
  dados: DadosHabilidade,
  completo: boolean,
  atual: { ano_inicial: number | null; ano_final: number | null } = {
    ano_inicial: null,
    ano_final: null,
  },
): HabilidadeLimpa {
  const c = new Coletor(1);
  const saida: HabilidadeLimpa = {};
  if (dados.codigo !== undefined || completo) {
    const antes = c.erros.length;
    const codigo = c
      .texto(dados.codigo, 'codigo', BNCC_LIMITES.codigo)
      .toUpperCase()
      .replace(/\s+/g, '');
    if (c.erros.length > antes) {
      // O texto já foi recusado (HTML, tipo): um erro por campo basta.
    } else if (!codigo) c.erro('codigo', 'Informe o código');
    else if (!CODIGO.test(codigo))
      c.erro(
        'codigo',
        'Use só letras, números, ponto ou hífen (ex.: EF15LP01)',
      );
    saida.codigo = codigo;
  }
  if (dados.descricao !== undefined || completo) {
    const descricao = c.texto(
      dados.descricao,
      'descricao',
      BNCC_LIMITES.descricao,
    );
    if (!descricao) c.erro('descricao', 'Informe a descrição');
    saida.descricao = descricao;
  }
  if (dados.eixo !== undefined)
    saida.eixo = c.texto(dados.eixo, 'eixo', BNCC_LIMITES.eixo);
  if (dados.ano_inicial !== undefined)
    saida.ano_inicial = ano(c, dados.ano_inicial, 'ano_inicial');
  if (dados.ano_final !== undefined)
    saida.ano_final = ano(c, dados.ano_final, 'ano_final');
  const inicial =
    saida.ano_inicial !== undefined ? saida.ano_inicial : atual.ano_inicial;
  const final =
    saida.ano_final !== undefined ? saida.ano_final : atual.ano_final;
  if (inicial !== null && final !== null && final < inicial)
    c.erro('ano_final', 'O ano final não pode vir antes do inicial');
  if (dados.ativo !== undefined)
    saida.ativo = c.booleano(dados.ativo, 'ativo', true);
  if (c.erros.length)
    throw new BadRequestException({
      message: 'Revise os dados da habilidade',
      erros: c.erros,
    });
  return saida;
}

/** Lista de ids de habilidades (até 10, sem repetição); lança 400 com o campo. */
export function idsDeHabilidades(valor: unknown, campo = 'bncc'): number[] {
  const erro = (mensagem: string) =>
    new BadRequestException({
      message: 'Revise as habilidades da BNCC',
      erros: [{ caminho: campo, mensagem }],
    });
  if (!Array.isArray(valor)) throw erro('Deve ser uma lista');
  if (valor.length > BNCC_LIMITES.porAula)
    throw erro(`No máximo ${BNCC_LIMITES.porAula} habilidades`);
  if (
    !valor.every(
      (id) =>
        Number.isInteger(id) && (id as number) > 0 && (id as number) < 2 ** 31,
    )
  )
    throw erro('Habilidade inválida');
  if (new Set(valor).size !== valor.length) throw erro('Habilidade repetida');
  return valor as number[];
}

/** Texto de busca do catálogo (até 80 caracteres); o LIKE escapa com `padraoLike`. */
export function termoDeBusca(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const termo = valor.trim().slice(0, BNCC_LIMITES.busca);
  return termo || null;
}

/* ---------- Agregação dos relatórios ---------- */

/** Habilidade marcada na versão publicada de uma aula da jornada de uma turma. */
export interface MarcaBncc {
  turmaId: number;
  aulaId: number;
  habilidadeId: number;
  codigo: string;
  descricao: string;
  eixo: string;
}

/** Números de uma aula numa turma: alunos que concluíram e notas de quiz (0 a 100). */
export interface NumerosDaAula {
  turmaId: number;
  aulaId: number;
  concluiram: number;
  quizzes: number;
  quizSoma: number;
}

export interface LinhaBncc {
  habilidadeId: number;
  codigo: string;
  descricao: string;
  eixo: string;
  /** Aulas distintas da jornada marcadas com a habilidade. */
  aulas: number;
  /**
   * % de conclusão: conclusões ÷ (alunos da turma × aulas marcadas na jornada
   * dela), somando as turmas. `null` sem alunos.
   */
  conclusao: number | null;
  /** Acerto médio nos quizzes dessas aulas (0 a 100); `null` sem quiz feito. */
  acertoQuiz: number | null;
  quizzes: number;
}

const chave = (turmaId: number, aulaId: number) => `${turmaId}:${aulaId}`;

/**
 * Junta marcações e números por habilidade. Cada par (turma, aula) conta uma
 * vez por habilidade, mesmo que a aula apareça repetida nas marcações. Só
 * contagens: nenhum dado de aluno entra ou sai.
 */
export function agregarBncc(
  marcas: MarcaBncc[],
  numeros: NumerosDaAula[],
  alunosPorTurma: Map<number, number>,
): LinhaBncc[] {
  const porPar = new Map(numeros.map((n) => [chave(n.turmaId, n.aulaId), n]));
  const grupos = new Map<
    number,
    { marca: MarcaBncc; pares: Set<string>; aulas: Set<number> }
  >();
  for (const marca of marcas) {
    const grupo = grupos.get(marca.habilidadeId) ?? {
      marca,
      pares: new Set<string>(),
      aulas: new Set<number>(),
    };
    grupo.pares.add(chave(marca.turmaId, marca.aulaId));
    grupo.aulas.add(marca.aulaId);
    grupos.set(marca.habilidadeId, grupo);
  }
  const linhas: LinhaBncc[] = [];
  for (const { marca, pares, aulas } of grupos.values()) {
    let possiveis = 0;
    let concluidas = 0;
    let quizzes = 0;
    let quizSoma = 0;
    for (const par of pares) {
      const turmaId = Number(par.split(':')[0]);
      const alunos = alunosPorTurma.get(turmaId) ?? 0;
      const n = porPar.get(par);
      possiveis += alunos;
      concluidas += Math.min(alunos, n?.concluiram ?? 0);
      quizzes += n?.quizzes ?? 0;
      quizSoma += n?.quizSoma ?? 0;
    }
    linhas.push({
      habilidadeId: marca.habilidadeId,
      codigo: marca.codigo,
      descricao: marca.descricao,
      eixo: marca.eixo,
      aulas: aulas.size,
      conclusao:
        possiveis > 0
          ? Math.min(100, Math.round((concluidas / possiveis) * 100))
          : null,
      acertoQuiz: quizzes > 0 ? Math.round(quizSoma / quizzes) : null,
      quizzes,
    });
  }
  return linhas.sort((a, b) =>
    a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true }),
  );
}
