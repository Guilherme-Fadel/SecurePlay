import {
  serializeRequestForLog,
  urlParaLog,
  urlWithoutQuery,
} from './request-log';

describe('log de requisições sem query string', () => {
  it('remove a query string e o fragmento da URL', () => {
    expect(urlWithoutQuery('/usuarios?search=maria@escola.test&page=2')).toBe(
      '/usuarios',
    );
    expect(urlWithoutQuery('/ranking#topo')).toBe('/ranking');
    expect(urlWithoutQuery('/saude')).toBe('/saude');
    expect(urlWithoutQuery(undefined)).toBeUndefined();
  });

  it('registra método, URL sem query, host, IP e porta, sem cabeçalhos', () => {
    const logged = serializeRequestForLog({
      method: 'GET',
      url: '/admin/alunos?search=Maria%20Souza',
      host: 'api.secureplaybr.com',
      ip: '203.0.113.7',
      headers: { authorization: 'Bearer segredo', 'accept-version': '1.0.0' },
      socket: { remotePort: 4433 },
    });
    expect(logged).toEqual({
      method: 'GET',
      url: '/admin/alunos',
      version: '1.0.0',
      host: 'api.secureplaybr.com',
      remoteAddress: '203.0.113.7',
      remotePort: 4433,
    });
    expect(JSON.stringify(logged)).not.toMatch(/Maria|segredo/);
  });

  it('troca o token do caminho por :token e mantém ids e slugs', () => {
    const token = 'Ab3dEf_hIjKlMnOpQrStUvWxYz0123456789-abcdef';
    expect(urlParaLog(`/responsaveis/relatorio/${token}?x=1`)).toBe(
      '/responsaveis/relatorio/:token',
    );
    expect(
      serializeRequestForLog({
        method: 'GET',
        url: `/responsaveis/relatorio/${token}`,
      }).url,
    ).toBe('/responsaveis/relatorio/:token');
    expect(urlParaLog('/turmas/12/alunos/34/responsaveis')).toBe(
      '/turmas/12/alunos/34/responsaveis',
    );
    expect(urlParaLog('/conteudos/seguranca-de-senhas-fortes-na-escola')).toBe(
      '/conteudos/seguranca-de-senhas-fortes-na-escola',
    );
  });
});
