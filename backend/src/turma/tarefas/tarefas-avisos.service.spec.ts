import { FindOperator } from 'typeorm';
import { TarefasAvisosService } from './tarefas-avisos.service';

const AGORA = new Date('2026-11-18T12:00:00Z');

describe('TarefasAvisosService.lembrarPrazos', () => {
  it('deixa fora do lote as já lembradas e marca a criada dentro das 24 h', async () => {
    const prazo = new Date(AGORA.getTime() + 10 * 60 * 60 * 1000);
    const recente = {
      id: 9,
      turma_id: 1,
      status: 'aberta',
      comeca_em: new Date(AGORA.getTime() - 60 * 60 * 1000),
      prazo,
      created_at: new Date(AGORA.getTime() - 60 * 60 * 1000),
      lembrete_prazo: null,
    };
    const find = jest
      .fn<Promise<unknown[]>, [{ where: Record<string, unknown> }]>()
      .mockResolvedValue([recente]);
    const update = jest.fn().mockResolvedValue({ affected: 1 });
    const dataSource = { getRepository: () => ({ find, update }) };
    const notify = jest.fn();
    const servico = new TarefasAvisosService(
      dataSource as never,
      { notify } as never,
    );

    expect(await servico.lembrarPrazos(AGORA)).toBe(0);

    const { where } = find.mock.calls[0][0];
    const filtro = where.lembrete_prazo as FindOperator<unknown>;
    expect(filtro).toBeInstanceOf(FindOperator);
    expect(filtro.type).toBe('raw');
    expect(notify).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith(
      { id: 9, prazo },
      { lembrete_prazo: prazo },
    );
  });
});
