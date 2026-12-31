import { menorIdaEVolta, percentualCpuSegurada } from './medida-servidor';

describe('medidas do servidor', () => {
  it('percentual de períodos com a CPU segurada (cgroup v1 e v2)', () => {
    expect(
      percentualCpuSegurada(
        'usage_usec 10\nnr_periods 200\nnr_throttled 50\nthrottled_usec 9\n',
      ),
    ).toBe(25);
    expect(percentualCpuSegurada('nr_periods 0\nnr_throttled 0\n')).toBeNull();
    expect(percentualCpuSegurada('usage_usec 10\n')).toBeNull();
  });

  it('mede três idas e fica com a menor; falha vira null', async () => {
    const operacao = jest.fn().mockResolvedValue(1);
    expect(await menorIdaEVolta(operacao)).toBeGreaterThanOrEqual(1);
    expect(operacao).toHaveBeenCalledTimes(3);
    expect(
      await menorIdaEVolta(() => Promise.reject(new Error('fora'))),
    ).toBeNull();
  });
});
