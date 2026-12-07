import { NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { TurmaPainelService } from './turma-painel.service';

const dia = (n: number) => new Date(Date.now() - n * 86400000);

function servico(respostas: unknown[][]) {
  const fila = [...respostas];
  const dataSource = {
    query: jest.fn(() => Promise.resolve(fila.shift() ?? [])),
  } as unknown as DataSource;
  const acesso = {
    carregarAtor: jest
      .fn()
      .mockResolvedValue({ id: 5, role: 'teacher', empresa_id: 1 }),
    assertPodeVerTurma: jest
      .fn()
      .mockResolvedValue({ id: 9, nome: '3º A', empresa_id: 1 }),
    assertPodeGerirAlunos: jest
      .fn()
      .mockResolvedValue({ id: 9, nome: '3º A', empresa_id: 1 }),
  };
  const convites = {
    criarParaEmpresa: jest.fn(),
    emitirLinkRedefinicaoAlunoDaEmpresa: jest.fn(),
  };
  return {
    convites,
    service: new TurmaPainelService(
      dataSource,
      acesso as never,
      {} as never,
      convites as never,
    ),
  };
}

describe('TurmaPainelService', () => {
  it('separa alunos parados e mostra as aulas com mais erros', async () => {
    const { service } = servico([
      [
        {
          id: 1,
          name: 'Ana Souza',
          nickname: 'Ana',
          last_seen_at: dia(1),
          ultima: dia(1),
          total_points: 100,
        },
        {
          id: 2,
          name: 'Bia Lima',
          nickname: null,
          last_seen_at: dia(20),
          ultima: dia(20),
          total_points: 50,
        },
        {
          id: 3,
          name: 'Caio Reis',
          nickname: null,
          last_seen_at: null,
          ultima: null,
          total_points: 0,
        },
      ],
      [
        { id: 10, title: 'Senhas', modulo: 'Módulo 1' },
        { id: 11, title: 'Golpes', modulo: 'Módulo 1' },
      ],
      [{ aula_id: 10, n: 2 }],
      [
        { aula_id: 10, n: 3, media: '90.00' },
        { aula_id: 11, n: 4, media: '40.00' },
      ],
    ]);
    const painel = await service.painel(5, 9);
    expect(painel.totalAlunos).toBe(3);
    expect(painel.ativosUltimos7Dias).toBe(1);
    expect(painel.xpMedio).toBe(50);
    expect(painel.parados.map((a) => a.id)).toEqual([3, 2]);
    expect(painel.aulas[0]).toMatchObject({
      id: 10,
      concluiram: 2,
      total: 3,
      mediaAcerto: 90,
    });
    expect(painel.aulasComMaisErros[0].id).toBe(11);
  });

  it('não mostra atividade de aluno que não é da turma', async () => {
    const { service } = servico([[]]);
    await expect(service.atividadeDoAluno(5, 9, 77)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('limita a folha de acesso a 60 convites e liga todos à turma', async () => {
    const { service, convites } = servico([]);
    convites.criarParaEmpresa.mockResolvedValue({
      convite: { expires_at: new Date() },
      token: 't',
    });
    const resposta = await service.convitesEmLote(5, 9, 500);
    expect(resposta.convites).toHaveLength(60);
    expect(convites.criarParaEmpresa).toHaveBeenCalledWith(
      1,
      5,
      expect.objectContaining({
        registration_mode: 'school_student',
        turma_id: 9,
      }),
    );
  });
});
