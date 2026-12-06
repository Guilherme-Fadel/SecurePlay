import { BadRequestException } from '@nestjs/common';
import {
  IMPORTACAO_MAX_LINHAS,
  assinaturaDaPrevia,
  lerPlanilha,
  limparTexto,
  marcarDuplicadas,
  marcarExistentesNaEscola,
  AVISO_JA_NA_ESCOLA,
  modeloCsv,
  separarCsv,
  validarNascimento,
} from './importacao-alunos';

const BOM = '\uFEFF';

function falhaCom(arquivo: string, trecho: string) {
  let erro: unknown;
  try {
    lerPlanilha(arquivo);
  } catch (e) {
    erro = e;
  }
  expect(erro).toBeInstanceOf(BadRequestException);
  expect((erro as Error).message).toContain(trecho);
}

describe('importação de alunos: leitura do CSV', () => {
  it('aceita BOM, ponto e vírgula, CRLF e linhas em branco', () => {
    const linhas = lerPlanilha(
      `${BOM}nome;apelido;data_nascimento\r\nAna Souza;Aninha;20/03/2015\r\n\r\n;;\r\nJoão da Silva;;2014-11-02\r\n`,
    );
    expect(linhas).toEqual([
      {
        linha: 2,
        nome: 'Ana Souza',
        apelido: 'Aninha',
        data_nascimento: '2015-03-20',
        email_responsavel: null,
        situacao: 'valida',
        motivos: [],
      },
      {
        linha: 5,
        nome: 'João da Silva',
        apelido: null,
        data_nascimento: '2014-11-02',
        email_responsavel: null,
        situacao: 'valida',
        motivos: [],
      },
    ]);
  });

  it('separa por vírgula respeitando aspas; vírgula e aspas no nome invalidam a linha', () => {
    const linhas = lerPlanilha(
      'Nome,Data de Nascimento\n"D\'Ávila, Maria",01/02/2016\n"Bia ""Lu"" Reis",\n',
    );
    expect(linhas.map((l) => [l.nome, l.data_nascimento, l.situacao])).toEqual([
      ["D'Ávila, Maria", '2016-02-01', 'invalida'],
      ['Bia "Lu" Reis', null, 'invalida'],
    ]);
    expect(separarCsv('a,"b\nc",d', ',')).toEqual([['a', 'b\nc', 'd']]);
  });

  it('recusa e-mail, telefone e documentos no arquivo inteiro', () => {
    falhaCom('nome;e-mail\nAna;ana@x.com', 'não pode ter e-mail, telefone');
    falhaCom('nome;Telefone\nAna;11999990000', 'não pode ter e-mail');
    falhaCom('nome,cpf\nAna,123', 'não pode ter e-mail');
    falhaCom('nome;turma\nAna;5A', 'Coluna não reconhecida');
    falhaCom('apelido\nAna', 'precisa ter a coluna "nome"');
    falhaCom('nome;nome\nAna;Ana', 'colunas repetidas');
  });

  it('aceita email_responsavel (e apelidos da coluna), normaliza e invalida e-mail ruim', () => {
    const linhas = lerPlanilha(
      'nome;E-mail do responsável\nAna Souza; Mae.Ana@Exemplo.com \nBia Reis;nao-e-email\nCaio Lima;\n',
    );
    expect(
      linhas.map((l) => [l.email_responsavel, l.situacao, l.motivos]),
    ).toEqual([
      ['mae.ana@exemplo.com', 'valida', []],
      [null, 'invalida', ['E-mail do responsável inválido.']],
      [null, 'valida', []],
    ]);
  });

  it('continua recusando outros dados do responsável e o e-mail do aluno', () => {
    falhaCom('nome;telefone_responsavel\nAna;119', 'não pode ter e-mail');
    falhaCom('nome;responsavel\nAna;Maria', 'não pode ter e-mail');
    falhaCom('nome;email_aluno\nAna;a@x.com', 'não pode ter e-mail');
  });

  it('a assinatura muda quando muda o e-mail do responsável', () => {
    const a = lerPlanilha('nome;email_responsavel\nAna Souza;a@x.com');
    const b = lerPlanilha('nome;email_responsavel\nAna Souza;b@x.com');
    expect(assinaturaDaPrevia(1, a)).not.toBe(assinaturaDaPrevia(1, b));
  });

  it('recusa arquivo vazio, sem alunos, grande demais ou fora de UTF-8', () => {
    falhaCom('', 'vazio');
    falhaCom('nome\n\n', 'nenhum aluno');
    const muitos = `nome\n${Array.from({ length: IMPORTACAO_MAX_LINHAS + 1 }, (_, i) => `Aluno ${'x'.repeat(3)} ${i}`).join('\n')}`;
    falhaCom(muitos, 'o limite é 300');
    falhaCom(`nome\n${'Ana Souza\n'.repeat(25000)}`, '200 KB');
    falhaCom('nome\nJo\uFFFDo', 'UTF-8');
    falhaCom('nome\n"Ana', 'aspas sem fechar');
  });

  it('marca linhas inválidas com o motivo, sem derrubar as outras', () => {
    const linhas = lerPlanilha(
      [
        'nome;apelido;data_nascimento',
        'Al;;',
        'Ana 2;;',
        `${'a'.repeat(101)};;`,
        'Bruno Lima;ab;',
        'Carla Dias;ok!;',
        'Davi Melo;;31/02/2015',
        'Eva Nunes;;01/01/2999',
        'Fábio Reis;;20/03/2015;extra',
        'Gil Souza;Gil_10;',
      ].join('\n'),
    );
    expect(linhas.map((l) => l.situacao)).toEqual([
      'invalida',
      'invalida',
      'invalida',
      'invalida',
      'invalida',
      'invalida',
      'invalida',
      'invalida',
      'valida',
    ]);
    expect(linhas[0].motivos).toEqual([
      'O nome precisa ter de 3 a 100 caracteres.',
    ]);
    expect(linhas[2].nome).toHaveLength(100);
    expect(linhas[7].motivos).toEqual([
      'A linha tem mais colunas que o cabeçalho.',
    ]);
  });

  it('normaliza nomes: espaços, caracteres de controle e invisíveis', () => {
    expect(limparTexto('  Ana\u0007  \u200BSouza\u202E\t ')).toBe('Ana Souza');
    const [linha] = lerPlanilha('nome\n"  maria\u0001   clara  "');
    expect(linha).toMatchObject({ nome: 'maria clara', situacao: 'valida' });
  });

  it('linhas com fórmula não passam (nome e apelido)', () => {
    const linhas = lerPlanilha(
      [
        'nome;apelido',
        '=HYPERLINK("http://x";"clique");',
        '+SOMA(1;2);',
        '-2+3;',
        '@cmd;',
        '"\t=1+1";',
        '"\r=1+1";',
        'Ana Souza;-cmd',
        'Bia Souza;@cmd',
        'Caio Souza;=1+1',
      ].join('\n'),
    );
    expect(linhas.every((l) => l.situacao === 'invalida')).toBe(true);
  });

  it('data de nascimento aceita DD/MM/AAAA e AAAA-MM-DD reais', () => {
    const hoje = new Date('2026-12-05T12:00:00Z');
    const motivos: string[] = [];
    expect(validarNascimento('29/02/2016', motivos, hoje)).toBe('2016-02-29');
    expect(validarNascimento('2015-12-31', motivos, hoje)).toBe('2015-12-31');
    expect(validarNascimento('', motivos, hoje)).toBeNull();
    expect(motivos).toEqual([]);
    expect(validarNascimento('29/02/2015', motivos, hoje)).toBeNull();
    expect(validarNascimento('12/31/2015', motivos, hoje)).toBeNull();
    expect(validarNascimento('06/12/2026', motivos, hoje)).toBeNull();
    expect(validarNascimento('01/01/1899', motivos, hoje)).toBeNull();
    expect(motivos).toHaveLength(4);
  });
});

describe('importação de alunos: duplicadas e assinatura', () => {
  const arquivo = [
    'nome',
    'Ana Souza',
    'ANA  SOUZA',
    'Ána Souza',
    'Bruno Lima',
    'Carla Dias',
    'Al',
  ].join('\n');

  it('marca repetidas no arquivo e nomes que já estão na turma', () => {
    const linhas = marcarDuplicadas(lerPlanilha(arquivo), ['bruno  lima']);
    expect(linhas.map((l) => [l.linha, l.situacao, l.motivos])).toEqual([
      [2, 'valida', []],
      [3, 'duplicada', ['Nome repetido na planilha (linha 2).']],
      [4, 'duplicada', ['Nome repetido na planilha (linha 2).']],
      [5, 'duplicada', ['Já existe aluno com este nome na turma.']],
      [6, 'valida', []],
      [7, 'invalida', ['O nome precisa ter de 3 a 100 caracteres.']],
    ]);
  });

  it('assinatura muda com a turma e com as linhas válidas', () => {
    const linhas = marcarDuplicadas(lerPlanilha(arquivo), []);
    const base = assinaturaDaPrevia(1, linhas);
    expect(base).toMatch(/^[a-f0-9]{64}$/);
    expect(assinaturaDaPrevia(1, linhas)).toBe(base);
    expect(assinaturaDaPrevia(2, linhas)).not.toBe(base);
    expect(
      assinaturaDaPrevia(
        1,
        marcarDuplicadas(lerPlanilha(arquivo), ['Carla Dias']),
      ),
    ).not.toBe(base);
  });
});

describe('importação de alunos: modelo CSV', () => {
  it('é só o cabeçalho, com BOM e ponto e vírgula', () => {
    expect(modeloCsv()).toBe(
      '\uFEFFnome;apelido;data_nascimento;email_responsavel\r\n',
    );
  });
});

describe('marcarExistentesNaEscola', () => {
  it('avisa só as linhas válidas com o mesmo nome (sem acento e caixa) e mantém a situação', () => {
    const linhas = marcarDuplicadas(
      lerPlanilha('nome\nJoão Silva\nJoao  silva\nMaria Reis\nAl'),
      [],
    );
    const marcadas = marcarExistentesNaEscola(linhas, ['JOAO SILVA', 'Al']);
    expect(marcadas.map((l) => [l.linha, l.situacao, l.avisos ?? []])).toEqual([
      [2, 'valida', [AVISO_JA_NA_ESCOLA]],
      [3, 'duplicada', []],
      [4, 'valida', []],
      [5, 'invalida', []],
    ]);
    expect(assinaturaDaPrevia(1, marcadas)).toBe(assinaturaDaPrevia(1, linhas));
  });
});
