import { AulaService } from '../conteudo/aula/aula.service';

/** A última aula do módulo emite o certificado depois do commit da conclusão. */
function montar(emitir: jest.Mock) {
  const aula = { id: 3, modulo_id: 8, active: true, xp: 10 };
  const completions = {
    replay: jest.fn().mockResolvedValue(null),
    complete: jest.fn().mockResolvedValue({ sucesso: true, xp_ganho: 10 }),
  };
  const service = new AulaService(
    { findOne: jest.fn().mockResolvedValue(aula) } as never,
    { count: jest.fn().mockResolvedValue(0) } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    completions as never,
    undefined,
    undefined,
    { emitirAoConcluir: emitir } as never,
  );
  return { service, completions };
}

describe('conclusão de aula emite o certificado do módulo', () => {
  it('chama a emissão do módulo da aula depois de concluir', async () => {
    const emitir = jest.fn().mockResolvedValue(undefined);
    const { service, completions } = montar(emitir);

    await expect(service.concluir(3, 7)).resolves.toMatchObject({
      sucesso: true,
    });

    expect(emitir).toHaveBeenCalledWith(7, 8);
    expect(completions.complete.mock.invocationCallOrder[0]).toBeLessThan(
      emitir.mock.invocationCallOrder[0],
    );
  });

  it('replay da conclusão não tenta emitir de novo', async () => {
    const emitir = jest.fn();
    const { service, completions } = montar(emitir);
    completions.replay.mockResolvedValueOnce({ sucesso: true });

    await service.concluir(3, 7);

    expect(emitir).not.toHaveBeenCalled();
  });
});
