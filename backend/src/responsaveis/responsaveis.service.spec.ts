import {
  ConflictException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { montarGestao } from './responsaveis-gestao.fake-spec';

jest.mock('./responsaveis-dados', () => ({
  carregarAluno: jest.fn((_m: unknown, id: number) =>
    Promise.resolve({
      id,
      primeiro_nome: 'Ana',
      escola: 'Escola Horizonte',
      turma: null,
    }),
  ),
}));

describe('ResponsaveisService: escopo da gestão', () => {
  it('professor da turma, admin da escola e plataforma veem; fora do escopo é 404', async () => {
    const { servico } = montarGestao();
    for (const ator of [1, 2, 5])
      await expect(servico.listar(ator, 40, 7)).resolves.toMatchObject({
        maximo: 2,
        itens: [],
      });
    // Admin de outra escola e professor de outra turma: 404 sem revelar nada.
    await expect(servico.listar(3, 40, 7)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(servico.listar(6, 40, 7)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      servico.adicionar(6, 40, 7, 'mae@x.com'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('aluno de outra turma (pela URL de uma turma permitida) ou anonimizado: 404', async () => {
    const { servico } = montarGestao();
    await expect(servico.listar(5, 40, 8)).rejects.toThrow(
      'Aluno não encontrado',
    );
    await expect(servico.listar(1, 40, 9)).rejects.toThrow(
      'Aluno não encontrado',
    );
    await expect(servico.listar(1, 40, 2)).rejects.toThrow(
      'Aluno não encontrado',
    );
  });
});

describe('ResponsaveisService: cadastro', () => {
  it('cadastra, manda a confirmação e a lista só mostra o e-mail mascarado', async () => {
    const { servico, tabelas, email, auditoria } = montarGestao();
    const resposta = await servico.adicionar(2, 40, 7, ' Mae.Ana@Exemplo.com ');
    expect(resposta).toMatchObject({
      envio: 'enviada',
      responsavel: { email_mascarado: 'm***@exemplo.com', status: 'pendente' },
    });
    expect(JSON.stringify(resposta)).not.toContain('mae.ana@exemplo.com');
    const linha = tabelas.ResponsavelAluno.linhas[0];
    expect(linha.email).toBe('mae.ana@exemplo.com');
    expect(linha.confirmacao_token_hash).toMatch(/^[a-f0-9]{64}$/);
    // O token vai no fragmento do link do e-mail; o banco guarda só o hash.
    const [destino, mensagem] = email.sendComposed.mock.calls[0] as [
      string,
      { content: { action: { url: string } } },
    ];
    expect(destino).toBe('mae.ana@exemplo.com');
    const token = mensagem.content.action.url.split('#')[1];
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(tabelas.ResponsavelAluno.linhas)).not.toContain(
      token,
    );
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: 'turma.responsavel_adicionado',
        alvoId: 7,
      }),
      expect.anything(),
    );
    expect(JSON.stringify(auditoria.registrar.mock.calls)).not.toContain(
      'exemplo.com',
    );

    const lista = await servico.listar(5, 40, 7);
    expect(JSON.stringify(lista)).not.toContain('mae.ana@exemplo.com');
    // Completo só ao abrir para editar.
    await expect(
      servico.obter(5, 40, 7, Number(linha.id)),
    ).resolves.toMatchObject({
      email: 'mae.ana@exemplo.com',
    });
  });

  it('até 2 responsáveis, sem e-mail repetido e com e-mail válido', async () => {
    const { servico } = montarGestao();
    await servico.adicionar(2, 40, 7, 'a@x.com');
    await expect(servico.adicionar(2, 40, 7, 'A@X.com')).rejects.toThrow(
      'já está cadastrado',
    );
    await servico.adicionar(2, 40, 7, 'b@x.com');
    await expect(servico.adicionar(2, 40, 7, 'c@x.com')).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(servico.adicionar(2, 40, 7, 'nao-e-email')).rejects.toThrow(
      'Informe um e-mail válido.',
    );
  });

  it('sem cota no dia, o cadastro fica na fila (não falha)', async () => {
    const { servico, email } = montarGestao({ cota: 1 });
    await servico.adicionar(2, 40, 7, 'a@x.com');
    const segundo = await servico.adicionar(2, 40, 7, 'b@x.com');
    expect(segundo).toMatchObject({
      envio: 'na_fila',
      responsavel: { na_fila: true },
    });
    expect(email.sendComposed).toHaveBeenCalledTimes(1);
  });

  it('editar troca o e-mail, volta a pendente e apaga links antigos', async () => {
    const { servico, tabelas } = montarGestao();
    const { responsavel } = await servico.adicionar(2, 40, 7, 'a@x.com');
    const linha = tabelas.ResponsavelAluno.linhas[0];
    linha.status = 'confirmado';
    const chaveAntiga = linha.descadastro_chave;
    tabelas.ResponsavelRelatorioLink.linhas.push({
      id: 1,
      responsavel_id: responsavel.id,
    });
    await servico.editar(2, 40, 7, responsavel.id, 'novo@x.com');
    expect(linha).toMatchObject({ email: 'novo@x.com', status: 'pendente' });
    expect(linha.descadastro_chave).not.toBe(chaveAntiga);
    expect(tabelas.ResponsavelRelatorioLink.linhas).toHaveLength(0);
  });

  it('remover apaga o responsável e audita sem e-mail', async () => {
    const { servico, tabelas, auditoria } = montarGestao();
    const { responsavel } = await servico.adicionar(2, 40, 7, 'a@x.com');
    await expect(servico.remover(5, 40, 7, responsavel.id)).resolves.toEqual({
      sucesso: true,
    });
    expect(tabelas.ResponsavelAluno.linhas).toHaveLength(0);
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ acao: 'turma.responsavel_removido' }),
      expect.anything(),
    );
    // Responsável de outro aluno pela URL deste: 404.
    await expect(servico.remover(5, 40, 7, 999)).rejects.toThrow(
      'Responsável não encontrado',
    );
  });
});

describe('ResponsaveisService: reenvio e relatório', () => {
  it('reenvia só para pendente e no máximo 3 vezes por dia por aluno', async () => {
    const { servico, tabelas, email } = montarGestao();
    const { responsavel } = await servico.adicionar(2, 40, 7, 'a@x.com');
    const hashAntigo =
      tabelas.ResponsavelAluno.linhas[0].confirmacao_token_hash;
    for (let i = 0; i < 3; i++)
      await expect(
        servico.reenviar(2, 40, 7, responsavel.id),
      ).resolves.toMatchObject({
        envio: 'enviada',
      });
    expect(tabelas.ResponsavelAluno.linhas[0].confirmacao_token_hash).not.toBe(
      hashAntigo,
    );
    const quarto = servico.reenviar(2, 40, 7, responsavel.id);
    await expect(quarto).rejects.toBeInstanceOf(HttpException);
    await expect(servico.reenviar(2, 40, 7, responsavel.id)).rejects.toThrow(
      'Limite de 3 reenvios',
    );
    expect(email.sendComposed).toHaveBeenCalledTimes(4);
    tabelas.ResponsavelAluno.linhas[0].status = 'confirmado';
    await expect(servico.reenviar(1, 40, 7, responsavel.id)).rejects.toThrow(
      'ainda não confirmou',
    );
  });

  it('gestão gera prévia do relatório com token novo de 1 hora, guardado só como hash', async () => {
    const { servico, tabelas } = montarGestao();
    const { caminho, expira_em } = await servico.gerarRelatorio(5, 40, 7);
    const token = caminho.replace('/responsavel/relatorio/', '');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const link = tabelas.ResponsavelRelatorioLink.linhas[0];
    expect(link).toMatchObject({
      aluno_id: 7,
      responsavel_id: null,
      origem: 'gestao',
      criado_por: 5,
    });
    expect(JSON.stringify(link)).not.toContain(token);
    const minutos = (new Date(expira_em).getTime() - Date.now()) / 60000;
    expect(minutos).toBeGreaterThan(55);
    expect(minutos).toBeLessThanOrEqual(60);
    await expect(servico.gerarRelatorio(6, 40, 7)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
