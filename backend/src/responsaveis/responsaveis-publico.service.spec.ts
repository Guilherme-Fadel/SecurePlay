import { NotFoundException } from '@nestjs/common';
import { ResponsaveisPublicoService } from './responsaveis-publico.service';
import { bancoFalso, repositorio } from './responsaveis-banco.fake-spec';
import { gerarToken, hashToken, tokenDescadastro } from './responsaveis-regras';

jest.mock('./responsaveis-dados', () => ({
  carregarAluno: jest.fn((_m: unknown, id: number) =>
    Promise.resolve(
      id === 7
        ? {
            id: 7,
            primeiro_nome: 'Ana',
            escola: 'Escola Horizonte',
            turma: null,
          }
        : null,
    ),
  ),
  resumoDoPeriodo: jest.fn().mockResolvedValue({
    aulas_concluidas: 2,
    jogos_jogados: 4,
    xp_ganho: 50,
    tarefas_feitas: 0,
    tarefas_atrasadas: 0,
    medalha_desafio: null,
    certificados_novos: [],
  }),
}));
jest.mock('./responsaveis-relatorio-dados', () => ({
  progressoPorModulo: jest.fn().mockResolvedValue([]),
  ultimasAulas: jest.fn().mockResolvedValue([]),
  jogosRecentes: jest.fn().mockResolvedValue({ dias: 30, jogos: [] }),
  tarefasDoAluno: jest.fn().mockResolvedValue([]),
  certificadosValidos: jest.fn().mockResolvedValue([]),
}));

const DIA = 24 * 60 * 60 * 1000;
const agora = () => new Date();

function montar() {
  process.env.JWT_SECRET = 'segredo-de-teste';
  const confirmar = gerarToken();
  const chave = gerarToken();
  const responsaveis = repositorio([
    {
      id: 1,
      aluno_id: 7,
      empresa_id: 3,
      email: 'mae@exemplo.com',
      status: 'pendente',
      confirmacao_token_hash: hashToken(confirmar),
      confirmacao_expira_em: new Date(Date.now() + DIA),
      confirmacao_enviada_em: agora(),
      descadastro_chave: chave,
      descadastro_token_hash: hashToken(tokenDescadastro(chave)),
    },
  ]);
  const links = repositorio([]);
  const { dataSource } = bancoFalso({
    ResponsavelAluno: responsaveis,
    ResponsavelRelatorioLink: links,
  });
  const servico = new ResponsaveisPublicoService(dataSource as never);
  return {
    servico,
    responsaveis,
    links,
    confirmar,
    descadastro: tokenDescadastro(chave),
  };
}

function novoLink(
  links: ReturnType<typeof montar>['links'],
  dados: Record<string, unknown>,
) {
  const token = gerarToken();
  links.linhas.push({
    id: links.linhas.length + 1,
    aluno_id: 7,
    responsavel_id: 1,
    token_hash: hashToken(token),
    origem: 'resumo',
    expira_em: new Date(Date.now() + DIA),
    ...dados,
  });
  return token;
}

describe('confirmação do responsável (double opt-in)', () => {
  it('confirma uma vez só: o token é apagado e o segundo uso é 404', async () => {
    const { servico, responsaveis, confirmar } = montar();
    await expect(servico.confirmar(confirmar)).resolves.toEqual({
      sucesso: true,
      primeiro_nome: 'Ana',
    });
    expect(responsaveis.linhas[0]).toMatchObject({
      status: 'confirmado',
      confirmacao_token_hash: null,
    });
    expect(responsaveis.linhas[0].confirmado_em).toBeInstanceOf(Date);
    await expect(servico.confirmar(confirmar)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('procura pelo hash: o próprio hash, token vencido ou malformado dão o mesmo 404', async () => {
    const { servico, responsaveis, confirmar } = montar();
    const hash = responsaveis.linhas[0].confirmacao_token_hash as string;
    await expect(servico.confirmar(hash)).rejects.toThrow(
      'Link inválido ou expirado',
    );
    await expect(servico.confirmar('curto')).rejects.toThrow(
      'Link inválido ou expirado',
    );
    responsaveis.linhas[0].confirmacao_expira_em = new Date(Date.now() - 1);
    await expect(servico.confirmar(confirmar)).rejects.toThrow(
      'Link inválido ou expirado',
    );
    expect(responsaveis.linhas[0].status).toBe('pendente');
  });

  it('descadastrado não volta a confirmar com o link antigo', async () => {
    const { servico, confirmar, descadastro } = montar();
    await servico.descadastrar(descadastro);
    await expect(servico.confirmar(confirmar)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('descadastro em um clique', () => {
  it('descadastra sem login, apaga os links do relatório e repetir continua dando certo', async () => {
    const { servico, responsaveis, links, descadastro } = montar();
    novoLink(links, {});
    await expect(servico.descadastrar(descadastro)).resolves.toEqual({
      sucesso: true,
    });
    expect(responsaveis.linhas[0]).toMatchObject({
      status: 'descadastrado',
      confirmacao_token_hash: null,
    });
    expect(links.linhas).toHaveLength(0);
    await expect(servico.descadastrar(descadastro)).resolves.toEqual({
      sucesso: true,
    });
  });

  it('token de confirmação não serve para descadastrar (tokens próprios)', async () => {
    const { servico, confirmar } = montar();
    await expect(servico.descadastrar(confirmar)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('relatório por link', () => {
  it('responsável confirmado lê o relatório: primeiro nome, escola, sem e-mail', async () => {
    const { servico, responsaveis, links } = montar();
    responsaveis.linhas[0].status = 'confirmado';
    const token = novoLink(links, {});
    const relatorio = await servico.relatorio(token);
    expect(relatorio).toMatchObject({
      aluno: { primeiro_nome: 'Ana', escola: 'Escola Horizonte', turma: null },
      previa_da_gestao: false,
      ultimos_7_dias: { aulas_concluidas: 2, jogos_jogados: 4, xp_ganho: 50 },
    });
    expect(JSON.stringify(relatorio)).not.toMatch(/exemplo\.com|@|token/);
  });

  it('vencido, de responsável pendente ou descadastrado, ou de aluno inativo: 404 genérico', async () => {
    const { servico, responsaveis, links } = montar();
    const vencido = novoLink(links, { expira_em: new Date(Date.now() - 1) });
    const pendente = novoLink(links, {});
    await expect(servico.relatorio(vencido)).rejects.toThrow(
      'Link inválido ou expirado',
    );
    await expect(servico.relatorio(pendente)).rejects.toThrow(
      'Link inválido ou expirado',
    );
    responsaveis.linhas[0].status = 'descadastrado';
    await expect(servico.relatorio(pendente)).rejects.toThrow(
      'Link inválido ou expirado',
    );
    const deOutroAluno = novoLink(links, {
      aluno_id: 8,
      responsavel_id: null,
      origem: 'gestao',
    });
    await expect(servico.relatorio(deOutroAluno)).rejects.toThrow(
      'Link inválido ou expirado',
    );
    await expect(servico.relatorio('x'.repeat(43))).rejects.toThrow(
      'Link inválido ou expirado',
    );
  });

  it('prévia da gestão (sem responsável) abre e se identifica como prévia', async () => {
    const { servico, links } = montar();
    const token = novoLink(links, { responsavel_id: null, origem: 'gestao' });
    await expect(servico.relatorio(token)).resolves.toMatchObject({
      previa_da_gestao: true,
    });
  });
});
