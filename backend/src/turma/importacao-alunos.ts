import { BadRequestException } from '@nestjs/common';
import { createHash } from 'crypto';
import { NICKNAME_PATTERN } from '../common/validators/nickname';
import { toCsv } from '../common/utils/csv';
import { validarEmailResponsavel } from '../responsaveis/responsaveis-planilha';

/**
 * Planilha de alunos (CSV UTF-8, `;` ou `,`, BOM opcional) com as colunas `nome`
 * (obrigatória), `apelido`, `data_nascimento` e `email_responsavel` (opcional: o
 * responsável recebe um pedido de confirmação antes de qualquer resumo). Tudo aqui
 * é puro: o service decide escopo, duplicidade na turma e gravação.
 */
export const IMPORTACAO_MAX_LINHAS = 300;
export const IMPORTACAO_MAX_BYTES = 200 * 1024;
export const IMPORTACAO_COLUNAS = [
  'nome',
  'apelido',
  'data_nascimento',
  'email_responsavel',
];

type Coluna = 'nome' | 'apelido' | 'data_nascimento' | 'email_responsavel';
export type Situacao = 'valida' | 'invalida' | 'duplicada';

export interface LinhaPlanilha {
  /** Linha no arquivo, contando o cabeçalho como 1. */
  linha: number;
  nome: string;
  apelido: string | null;
  data_nascimento: string | null;
  /** E-mail do responsável (normalizado). Só a gestão vê, e mascarado na prévia. */
  email_responsavel: string | null;
  situacao: Situacao;
  motivos: string[];
  /** Alertas que não impedem a criação (ex.: nome que já existe em outra turma da escola). */
  avisos?: string[];
}

export const AVISO_JA_NA_ESCOLA =
  'Já existe na escola um aluno com este nome. Confira se não é a mesma criança antes de criar outra conta.';

const ALIASES: Record<string, Coluna> = {
  nome: 'nome',
  nome_completo: 'nome',
  apelido: 'apelido',
  data_nascimento: 'data_nascimento',
  data_de_nascimento: 'data_nascimento',
  nascimento: 'data_nascimento',
  email_responsavel: 'email_responsavel',
  email_do_responsavel: 'email_responsavel',
  e_mail_responsavel: 'email_responsavel',
  e_mail_do_responsavel: 'email_responsavel',
};
// Dados que a escola não deve mandar sobre a criança: o arquivo inteiro é recusado
// (o e-mail do responsável entra só pelas colunas reconhecidas acima).
const PROIBIDAS =
  /^(e_?mail|email_.*|telefone.*|celular.*|whats_?app|fone|cpf|rg|documento|endereco|responsavel.*)$/;
const CONTROLE = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;
const NOME = /^\p{L}[\p{L}\p{M}'’ .-]*$/u;
const FORMULA = /^[=+\-@]/;

function erro(mensagem: string): never {
  throw new BadRequestException(mensagem);
}

/** Sem controles (inclusive invisíveis e de direção), espaços colapsados e NFC. */
export function limparTexto(valor: string): string {
  return valor
    .normalize('NFC')
    .replace(CONTROLE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Chave de comparação: sem acento, sem caixa e sem espaço repetido. */
export function chaveDeNome(nome: string): string {
  return limparTexto(nome)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-BR');
}

function nomeDaColuna(valor: string): string {
  return chaveDeNome(valor)
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z_]/g, '');
}

/** Campo entre aspas a partir de `inicio` (a aspa de abertura): texto e posição depois do fechamento. */
function campoEntreAspas(texto: string, inicio: number) {
  let valor = '';
  let i = inicio + 1;
  for (;;) {
    const fim = texto.indexOf('"', i);
    if (fim < 0) erro('O arquivo tem aspas sem fechar. Confira a planilha.');
    valor += texto.slice(i, fim);
    if (texto[fim + 1] !== '"') return { valor, proximo: fim + 1 };
    valor += '"';
    i = fim + 2;
  }
}

/** CSV com aspas (RFC 4180): aspas dobradas escapam, quebra de linha dentro de aspas é aceita. */
export function separarCsv(texto: string, separador: string): string[][] {
  const linhas: string[][] = [];
  let linha: string[] = [];
  let campo = '';
  let i = 0;
  while (i < texto.length) {
    const c = texto[i];
    if (c === '"' && campo === '') {
      const lido = campoEntreAspas(texto, i);
      campo = lido.valor;
      i = lido.proximo;
      continue;
    }
    if (c === separador || c === '\n') {
      linha.push(campo);
      campo = '';
      if (c === '\n') {
        linhas.push(linha);
        linha = [];
      }
    } else campo += c;
    i += 1;
  }
  if (campo !== '' || linha.length) linhas.push([...linha, campo]);
  return linhas;
}

function separadorDoCabecalho(primeira: string): string {
  const pontoEVirgula = primeira.split(';').length;
  const virgula = primeira.split(',').length;
  return virgula > pontoEVirgula ? ',' : ';';
}

function lerCabecalho(celulas: string[]): Coluna[] {
  const nomes = celulas.map(nomeDaColuna);
  const proibidas = nomes.filter(
    (nome) => !ALIASES[nome] && PROIBIDAS.test(nome),
  );
  if (proibidas.length)
    erro(
      'A planilha não pode ter e-mail, telefone, documento ou endereço do aluno. O e-mail do responsável vai só na coluna email_responsavel.',
    );
  const colunas = nomes.map((nome, indice) => {
    const coluna = ALIASES[nome];
    if (!coluna)
      erro(
        `Coluna não reconhecida: "${limparTexto(celulas[indice]).slice(0, 40) || '(vazia)'}". Use o modelo: nome, apelido, data_nascimento, email_responsavel.`,
      );
    return coluna;
  });
  if (!colunas.includes('nome'))
    erro(
      'A primeira linha precisa ter a coluna "nome". Salve a planilha como CSV UTF-8 a partir do modelo.',
    );
  if (new Set(colunas).size !== colunas.length)
    erro('A planilha tem colunas repetidas.');
  return colunas;
}

function validarNome(bruto: string, motivos: string[]): string {
  const nome = limparTexto(bruto);
  if (!nome) motivos.push('Informe o nome.');
  else if (nome.length < 3 || nome.length > 100)
    motivos.push('O nome precisa ter de 3 a 100 caracteres.');
  else if (!NOME.test(nome))
    motivos.push(
      'O nome deve começar com letra e usar só letras, espaço, hífen, ponto e apóstrofo.',
    );
  return nome.slice(0, 100);
}

function validarApelido(bruto: string, motivos: string[]): string | null {
  const apelido = limparTexto(bruto);
  if (!apelido) return null;
  if (apelido.length < 3 || apelido.length > 24)
    motivos.push('O apelido precisa ter de 3 a 24 caracteres.');
  else if (FORMULA.test(apelido) || !NICKNAME_PATTERN.test(apelido))
    motivos.push(
      'O apelido pode usar letras, números, espaço, hífen e sublinhado, sem começar com símbolo.',
    );
  return apelido.slice(0, 24);
}

function dataIso(ano: number, mes: number, dia: number): string | null {
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  if (
    data.getUTCFullYear() !== ano ||
    data.getUTCMonth() !== mes - 1 ||
    data.getUTCDate() !== dia
  )
    return null;
  return data.toISOString().slice(0, 10);
}

/** `DD/MM/AAAA` ou `AAAA-MM-DD`; nula quando vazia. */
export function validarNascimento(
  bruto: string,
  motivos: string[],
  hoje = new Date(),
): string | null {
  const valor = limparTexto(bruto);
  if (!valor) return null;
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(valor);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  const data = br
    ? dataIso(Number(br[3]), Number(br[2]), Number(br[1]))
    : iso
      ? dataIso(Number(iso[1]), Number(iso[2]), Number(iso[3]))
      : null;
  if (!data) {
    motivos.push('Data de nascimento inválida. Use DD/MM/AAAA.');
    return null;
  }
  if (data < '1900-01-01' || data > hoje.toISOString().slice(0, 10)) {
    motivos.push('Data de nascimento fora do intervalo aceito.');
    return null;
  }
  return data;
}

function lerLinha(
  colunas: Coluna[],
  celulas: string[],
  linha: number,
): LinhaPlanilha {
  const motivos: string[] = [];
  const valor = (coluna: Coluna) => {
    const indice = colunas.indexOf(coluna);
    return indice < 0 ? '' : (celulas[indice] ?? '');
  };
  if (celulas.length > colunas.length)
    motivos.push('A linha tem mais colunas que o cabeçalho.');
  const nome = validarNome(valor('nome'), motivos);
  const apelido = validarApelido(valor('apelido'), motivos);
  const data_nascimento = validarNascimento(valor('data_nascimento'), motivos);
  const email_responsavel = validarEmailResponsavel(
    valor('email_responsavel'),
    motivos,
  );
  return {
    linha,
    nome,
    apelido,
    data_nascimento,
    email_responsavel,
    situacao: motivos.length ? 'invalida' : 'valida',
    motivos,
  };
}

/** Lê o arquivo inteiro; problemas do arquivo viram 400 e os de cada linha ficam na linha. */
export function lerPlanilha(arquivo: string): LinhaPlanilha[] {
  if (Buffer.byteLength(arquivo, 'utf8') > IMPORTACAO_MAX_BYTES)
    erro('O arquivo passa de 200 KB. Divida a planilha em partes menores.');
  if (arquivo.includes('\u0000') || arquivo.includes('\uFFFD'))
    erro('O arquivo não parece ser um CSV em UTF-8. Salve como "CSV UTF-8".');
  const texto = arquivo.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const primeira = texto.split('\n', 1)[0] ?? '';
  const [cabecalho, ...resto] = separarCsv(
    texto,
    separadorDoCabecalho(primeira),
  );
  if (!cabecalho || cabecalho.every((celula) => !celula.trim()))
    erro('O arquivo está vazio.');
  const colunas = lerCabecalho(cabecalho);
  const dados = resto
    .map((celulas, indice) => ({ celulas, linha: indice + 2 }))
    .filter(({ celulas }) => celulas.some((celula) => limparTexto(celula)));
  if (!dados.length)
    erro('A planilha não tem nenhum aluno abaixo do cabeçalho.');
  if (dados.length > IMPORTACAO_MAX_LINHAS)
    erro(
      `A planilha tem ${dados.length} alunos; o limite é ${IMPORTACAO_MAX_LINHAS} por importação.`,
    );
  return dados.map(({ celulas, linha }) => lerLinha(colunas, celulas, linha));
}

/** Repetidos no arquivo (a partir da segunda ocorrência) e nomes que já estão na turma. */
export function marcarDuplicadas(
  linhas: LinhaPlanilha[],
  nomesNaTurma: Iterable<string>,
): LinhaPlanilha[] {
  const naTurma = new Set([...nomesNaTurma].map(chaveDeNome));
  const vistas = new Map<string, number>();
  return linhas.map((linha) => {
    if (linha.situacao !== 'valida') return linha;
    const chave = chaveDeNome(linha.nome);
    const anterior = vistas.get(chave);
    if (anterior === undefined) vistas.set(chave, linha.linha);
    const motivos = [
      ...(anterior !== undefined
        ? [`Nome repetido na planilha (linha ${anterior}).`]
        : []),
      ...(naTurma.has(chave)
        ? ['Já existe aluno com este nome na turma.']
        : []),
    ];
    return motivos.length
      ? { ...linha, situacao: 'duplicada', motivos }
      : linha;
  });
}

/**
 * Aviso, sem bloquear, para linhas válidas cujo nome já existe entre os alunos da
 * mesma escola (fora desta turma). Não entra na assinatura: só informa a gestão.
 */
export function marcarExistentesNaEscola(
  linhas: LinhaPlanilha[],
  nomesNaEscola: Iterable<string>,
): LinhaPlanilha[] {
  const naEscola = new Set([...nomesNaEscola].map(chaveDeNome));
  return linhas.map((linha) =>
    linha.situacao === 'valida' && naEscola.has(chaveDeNome(linha.nome))
      ? { ...linha, avisos: [AVISO_JA_NA_ESCOLA] }
      : linha,
  );
}

/** Amarra a confirmação à prévia: mesma turma e as mesmas linhas válidas. */
export function assinaturaDaPrevia(
  turmaId: number,
  linhas: LinhaPlanilha[],
): string {
  const validas = linhas
    .filter((linha) => linha.situacao === 'valida')
    .map((l) => [
      l.linha,
      l.nome,
      l.apelido,
      l.data_nascimento,
      l.email_responsavel,
    ]);
  return createHash('sha256')
    .update(JSON.stringify({ turmaId, validas }))
    .digest('hex');
}

/** Modelo para baixar: só o cabeçalho, pelo mesmo gerador protegido contra fórmula. */
export function modeloCsv(): string {
  return toCsv(IMPORTACAO_COLUNAS, []);
}
