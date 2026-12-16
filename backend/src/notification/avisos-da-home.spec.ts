import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  AvisosDaHomeService,
  LerAvisosDaHomeDto,
  avisosDasChaves,
  chavesDosAvisos,
} from './avisos-da-home';

const SALA = '0b6f0b5e-3c1d-4d7e-9a43-6f1e2c3b4a5d';

describe('Avisos da Home pelas notificações', () => {
  it('separa as chaves não lidas por tipo e ignora o resto', () => {
    expect(
      avisosDasChaves([
        `sala-ao-vivo:${SALA}`,
        'tarefa-nova:7',
        'desafio-inicio:9',
        'tarefa-lembrete:7:123',
        'tarefa-nova:abc',
        null,
      ]),
    ).toEqual({ salas: [SALA], tarefas: [7], desafios: [9] });
  });

  it('monta as chaves só a partir dos ids validados', () => {
    expect(
      chavesDosAvisos({ salas: [SALA], tarefas: [1], desafios: [2] }),
    ).toEqual([`sala-ao-vivo:${SALA}`, 'tarefa-nova:1', 'desafio-inicio:2']);
  });

  it('o corpo recusa ids inválidos e listas grandes demais', async () => {
    for (const corpo of [
      { salas: ['x%'] },
      { tarefas: [0] },
      { desafios: ['1'] },
      { tarefas: Array.from({ length: 51 }, (_, i) => i + 1) },
    ])
      expect(
        (await validate(plainToInstance(LerAvisosDaHomeDto, corpo))).length,
      ).toBeGreaterThan(0);
    expect(
      await validate(
        plainToInstance(LerAvisosDaHomeDto, { salas: [SALA], tarefas: [3] }),
      ),
    ).toEqual([]);
  });

  it('lê e dá baixa sempre na conta da sessão', async () => {
    const repo = {
      find: jest.fn().mockResolvedValue([{ group_key: 'tarefa-nova:4' }]),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const service = new AvisosDaHomeService(repo as never);
    await expect(service.naoLidos(3)).resolves.toEqual({
      salas: [],
      tarefas: [4],
      desafios: [],
    });
    const filtros = (repo.find.mock.calls[0] as [{ where: object[] }])[0].where;
    expect(filtros).toHaveLength(3);
    for (const filtro of filtros)
      expect(filtro).toMatchObject({ usuario_id: 3, readed: false });
    await service.ler(3, { tarefas: [4] });
    expect(repo.update).toHaveBeenCalledWith(
      expect.objectContaining({ usuario_id: 3, readed: false }),
      { readed: true },
    );
    repo.update.mockClear();
    await service.ler(3, {});
    expect(repo.update).not.toHaveBeenCalled();
  });
});
