import { AquecimentoService } from './aquecimento.service';

function montar(aluno: { id: number } | undefined, leitura = jest.fn()) {
  const consulta: Record<string, jest.Mock> = {
    getRawOne: jest.fn().mockResolvedValue(aluno),
  };
  for (const passo of ['innerJoin', 'select', 'where', 'orderBy', 'limit'])
    consulta[passo] = jest.fn(() => consulta);
  const service = new AquecimentoService(
    {
      getRepository: () => ({ createQueryBuilder: () => consulta }),
    } as never,
    {
      getStats: leitura,
      getJourney: leitura,
      getWeeklyStreak: leitura,
      getRanking: leitura,
    } as never,
    { listGames: leitura } as never,
  );
  return { service, consulta, leitura };
}

describe('AquecimentoService', () => {
  it('repete as leituras da home com um aluno existente', async () => {
    const { service, leitura } = montar(
      { id: 7 },
      jest.fn().mockResolvedValue({}),
    );
    await service.aquecer();
    expect(leitura).toHaveBeenCalledTimes(15);
    expect(leitura.mock.calls.every(([id]) => id === 7)).toBe(true);
  });

  it('sem aluno não lê nada; erro no banco ou nas leituras não derruba', async () => {
    const vazio = montar(undefined);
    await vazio.service.aquecer();
    expect(vazio.leitura).not.toHaveBeenCalled();
    const falha = montar(
      { id: 7 },
      jest.fn().mockRejectedValue(new Error('x')),
    );
    await expect(falha.service.aquecer()).resolves.toBeUndefined();
    falha.consulta.getRawOne.mockRejectedValue(new Error('banco'));
    await expect(falha.service.aquecer()).resolves.toBeUndefined();
  });

  it('leitura presa não segura a API além do prazo', async () => {
    const { service } = montar(
      { id: 7 },
      jest.fn(() => new Promise(() => undefined)),
    );
    await expect(service.aquecer(20)).resolves.toBeUndefined();
  });
});
