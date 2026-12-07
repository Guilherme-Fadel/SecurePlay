import { ignorarNasMetricas, normalizarRota } from './metricas-rota';

describe('normalizarRota', () => {
  it('usa o padrão do Fastify com método, sem query nem expressão do parâmetro', () => {
    expect(normalizarRota('get', '/turmas/:id/alunos')).toBe(
      'GET /turmas/:id/alunos',
    );
    expect(normalizarRota('POST', '/x/:id(^\\d+)?a=1')).toBe('POST /x/:id');
    expect(normalizarRota('DELETE', '/')).toBe('DELETE /');
  });

  it('nunca deixa id, uuid, hash, token ou e-mail num segmento', () => {
    const rota = normalizarRota(
      'GET',
      '/u/12345/550e8400-e29b-41d4-a716-446655440000/abcdef0123456789abcd/Ab3dEf6hIj9kLm2nOp5qRs8t/fulano@exemplo.com',
    );
    expect(rota).toBe('GET /u/:valor/:valor/:valor/:valor/:valor');
    expect(rota).not.toMatch(/\d{3}|@|exemplo/);
  });

  it('segmento muito longo ou com caracteres estranhos é limpo', () => {
    expect(normalizarRota('GET', `/a/${'x'.repeat(60)}`)).toBe('GET /a/:valor');
    expect(normalizarRota('GET', '/a b/c|d\n')).toBe('GET /a_b/c_d_');
    expect(normalizarRota('GET', `/${'a/'.repeat(200)}`).length).toBeLessThan(
      200,
    );
  });

  it('sem rota casada (404) e método desconhecido têm rótulos fixos', () => {
    expect(normalizarRota('GET', undefined)).toBe('GET (sem rota)');
    expect(normalizarRota('PROPFIND', '/a')).toBe('OUTRO /a');
    expect(normalizarRota(undefined, undefined)).toBe('OUTRO (sem rota)');
  });

  it('ignora preflight e o /health do Render', () => {
    expect(ignorarNasMetricas('OPTIONS', '/turmas')).toBe(true);
    expect(ignorarNasMetricas('GET', '/health')).toBe(true);
    expect(ignorarNasMetricas('GET', '/turmas')).toBe(false);
  });
});
