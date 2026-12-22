import type { DataSource } from 'typeorm';
import { RelatoriosService } from './relatorios.service';

function servico(linhas: unknown[]) {
  const registrar = jest.fn().mockResolvedValue(undefined);
  const dataSource = {
    query: jest.fn().mockResolvedValue(linhas),
  } as unknown as DataSource;
  return {
    registrar,
    service: new RelatoriosService(dataSource, { registrar } as never),
  };
}

describe('RelatoriosService', () => {
  const usuario = {
    id: 1,
    name: 'Ana Souza',
    nickname: 'Aninha',
    username: 'ana',
    email: 'ana@escola.br',
    role: 'user',
    active: 1,
    turma: '3º A',
    consentimento_status: 'pendente',
    last_login_at: null,
    last_seen_at: null,
  };

  it('por padrão não leva nome, usuário nem e-mail', async () => {
    const { service, registrar } = servico([usuario]);
    const arquivo = await service.usuarios(5, 9, false);
    expect(arquivo.conteudo).toContain('Aninha');
    expect(arquivo.conteudo).not.toContain('Ana Souza');
    expect(arquivo.conteudo).not.toContain('ana@escola.br');
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        empresaId: 5,
        atorId: 9,
        acao: 'relatorio.exportado',
        detalhes: {
          tipo: 'usuarios',
          linhas: 1,
          dados_pessoais: false,
          formato: 'csv',
        },
      }),
    );
  });

  it('com dados pessoais inclui nome e e-mail e registra isso na auditoria', async () => {
    const { service, registrar } = servico([usuario]);
    const arquivo = await service.usuarios(5, 9, true);
    expect(arquivo.conteudo).toContain('Ana Souza');
    expect(arquivo.conteudo).toContain('ana@escola.br');
    const chamada = registrar.mock.calls[0] as [
      { detalhes: { dados_pessoais: boolean } },
    ];
    expect(chamada[0].detalhes.dados_pessoais).toBe(true);
  });

  it('em todas as empresas inclui a coluna Empresa e audita cada empresa separadamente', async () => {
    const { service, registrar } = servico([
      { ...usuario, empresa_id: 5, empresa: 'Escola A' },
      { ...usuario, id: 2, empresa_id: 5, empresa: 'Escola A' },
      { ...usuario, id: 3, empresa_id: 7, empresa: 'Escola B' },
    ]);
    const arquivo = await service.usuarios(null, 9, false);
    expect(arquivo.conteudo).toContain('Empresa');
    expect(arquivo.conteudo).toContain('Escola B');
    expect(registrar).toHaveBeenCalledTimes(2);
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        empresaId: 5,
        detalhes: {
          tipo: 'usuarios',
          linhas: 2,
          dados_pessoais: false,
          formato: 'csv',
        },
      }),
    );
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({ empresaId: 7 }),
    );
  });

  it('em PDF: arquivo .pdf, perfil por extenso e formato na auditoria', async () => {
    const { service, registrar } = servico([usuario]);
    const arquivo = await service.usuarios(5, 9, false, 'pdf');
    expect(arquivo.nome).toMatch(/^usuarios-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(Buffer.isBuffer(arquivo.conteudo)).toBe(true);
    expect((arquivo.conteudo as Buffer).subarray(0, 5).toString()).toBe(
      '%PDF-',
    );
    expect(registrar).toHaveBeenCalledWith(
      expect.objectContaining({
        detalhes: expect.objectContaining({ formato: 'pdf' }) as unknown,
      }),
    );
  });

  it('neutraliza fórmula em apelido digitado pelo aluno', async () => {
    const { service } = servico([
      { ...usuario, nickname: '=HYPERLINK("http://x")' },
    ]);
    const arquivo = await service.usuarios(5, 9, false);
    expect(arquivo.conteudo).toContain(`"'=HYPERLINK(""http://x"")"`);
  });
});
