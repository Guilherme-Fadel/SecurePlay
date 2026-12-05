import {
  ForbiddenException,
  InternalServerErrorException,
} from '@nestjs/common';
import {
  isClientError,
  sampleRate,
  scrubBreadcrumb,
  scrubEvent,
  scrubSpan,
  scrubText,
  scrubUrl,
} from './sentry-scrub';

describe('sentry-scrub', () => {
  describe('scrubUrl', () => {
    it('remove query string e fragmento', () => {
      expect(
        scrubUrl('https://api.x.com/admin/usuarios?busca=maria@x.com#a'),
      ).toBe('https://api.x.com/admin/usuarios');
      expect(scrubUrl('/cadastro?token=abc')).toBe('/cadastro');
    });

    it('troca segmentos com cara de token', () => {
      expect(scrubUrl('/cadastro/Zx9_aB3cD4eF5gH6iJ7kL8mN9oP0')).toBe(
        '/cadastro/:token',
      );
      expect(scrubUrl('/turmas/42/alunos')).toBe('/turmas/42/alunos');
    });
  });

  describe('scrubText', () => {
    it('remove e-mails, números longos, textos entre aspas e tokens', () => {
      const texto = scrubText(
        "Duplicate entry 'joao@escola.com' for key 'email' CPF 123.456.789-09 tel 11987654321 Bearer abc.def eyJhbGciOi.eyJzdWIiOjF9.sig",
      );
      expect(texto).not.toMatch(/joao|escola|123\.456|987654|abc\.def|eyJ/);
      expect(texto).toContain('Duplicate entry');
      expect(texto).toContain('Bearer [token]');
    });

    it('limpa a query de URLs no meio do texto', () => {
      expect(
        scrubText('falhou GET https://s3.x.com/a.png?X-Amz-Signature=1 ok'),
      ).toBe('falhou GET https://s3.x.com/a.png ok');
    });

    it('mantém mensagens sem dado pessoal', () => {
      expect(scrubText('Cannot read properties of undefined')).toBe(
        'Cannot read properties of undefined',
      );
    });
  });

  describe('isClientError', () => {
    it('reconhece HttpException 4xx e axios 4xx/sem resposta', () => {
      expect(isClientError(new ForbiddenException())).toBe(true);
      expect(isClientError(new InternalServerErrorException())).toBe(false);
      expect(
        isClientError({ isAxiosError: true, response: { status: 404 } }),
      ).toBe(true);
      expect(isClientError({ isAxiosError: true })).toBe(true);
      expect(
        isClientError({ isAxiosError: true, response: { status: 502 } }),
      ).toBe(false);
      expect(isClientError(new Error('x'))).toBe(false);
    });
  });

  describe('scrubEvent', () => {
    const evento = () => ({
      event_id: '1',
      message: 'erro para maria@x.com',
      server_name: 'srv-123',
      extra: { corpo: { senha: '123' } },
      request: {
        method: 'POST',
        url: 'https://api.x.com/auth/login?email=maria@x.com',
        data: { email: 'maria@x.com', password: 'segredo' },
        cookies: { token: 'jwt' },
        headers: { authorization: 'Bearer abc', cookie: 'token=jwt' },
        query_string: 'email=maria@x.com',
        env: { REMOTE_ADDR: '1.2.3.4' },
      },
      user: {
        id: 7,
        email: 'maria@x.com',
        ip_address: '1.2.3.4',
        username: 'maria',
      },
      exception: {
        values: [
          { type: 'QueryFailedError', value: "Duplicate entry 'maria@x.com'" },
        ],
      },
      breadcrumbs: [
        { category: 'console', message: 'maria@x.com' },
        { category: 'ui.click', message: 'input[name="senha"]' },
        {
          category: 'http',
          data: {
            url: 'https://api.x.com/u?nome=maria',
            method: 'GET',
            status_code: 500,
            'http.query': '?nome=maria',
            body: '{"nome":"maria"}',
          },
        },
      ],
    });

    it('mantém só método, rota sem query e id do usuário', () => {
      const limpo = scrubEvent(evento());
      expect(limpo).not.toBeNull();
      expect(limpo?.request).toEqual({
        method: 'POST',
        url: 'https://api.x.com/auth/login',
      });
      expect(limpo?.user).toEqual({ id: '7' });
      expect(limpo?.extra).toBeUndefined();
      expect(limpo?.server_name).toBeUndefined();
      expect(limpo?.breadcrumbs).toEqual([
        {
          category: 'http',
          data: { url: 'https://api.x.com/u', method: 'GET', status_code: 500 },
        },
      ]);
      expect(JSON.stringify(limpo)).not.toMatch(
        /maria|segredo|Bearer|jwt|1\.2\.3\.4/,
      );
    });

    it('de contexts sobra só o trace e de tags só as permitidas', () => {
      const limpo = scrubEvent({
        contexts: {
          trace: {
            trace_id: 'a'.repeat(32),
            span_id: 'b'.repeat(16),
            op: 'http.server',
            status: 'internal_error',
            data: { 'http.query': 'nome=maria' },
            parent_span_id: 'c'.repeat(16),
          },
          runtime: { name: 'node', version: 'v22' },
          device: { hostname: 'srv-maria' },
          culture: { timezone: 'America/Sao_Paulo' },
          aluno: { nome: 'Maria' },
        },
        tags: {
          request_id: 'req-1234abcd',
          handled: false,
          email: 'maria@x.com',
          turma: '5º A',
          level: 'error',
          mechanism: 'texto com espaço e "aspas"',
        },
      });
      expect(limpo?.contexts).toEqual({
        trace: {
          trace_id: 'a'.repeat(32),
          span_id: 'b'.repeat(16),
          op: 'http.server',
          status: 'internal_error',
        },
      });
      expect(limpo?.tags).toEqual({
        request_id: 'req-1234abcd',
        handled: false,
        level: 'error',
      });
      expect(JSON.stringify(limpo)).not.toMatch(/maria|Maria|srv-|5º/);
    });

    it('sem trace, contexts some por inteiro', () => {
      const limpo = scrubEvent({ contexts: { os: { name: 'Linux' } } });
      expect(limpo?.contexts).toBeUndefined();
    });

    it('descarta erros 4xx', () => {
      expect(
        scrubEvent(evento(), { originalException: new ForbiddenException() }),
      ).toBeNull();
      expect(
        scrubEvent(evento(), { originalException: new Error('falha') }),
      ).not.toBeNull();
    });

    it('limpa spans de transações', () => {
      const limpo = scrubEvent({
        transaction: 'GET /admin/usuarios?q=maria',
        spans: [
          {
            description: "SELECT * FROM usuario WHERE email = 'maria@x.com'",
            data: {
              'db.statement': "email = 'maria@x.com'",
              'url.full': 'https://x.com/a?b=c',
            },
          },
        ],
      });
      expect(limpo?.transaction).toBe('GET /admin/usuarios');
      expect(JSON.stringify(limpo)).not.toMatch(/maria|b=c/);
    });
  });

  it('scrubSpan limpa nome e atributos de spans em streaming', () => {
    const span = scrubSpan({
      span_id: '1',
      name: 'GET /admin/usuarios?busca=maria',
      attributes: {
        'http.response.status_code': 200,
        'url.full': 'https://api.x.com/admin/usuarios?busca=maria',
        'url.query': 'busca=maria',
        'db.statement': "SELECT 1 FROM usuario WHERE email = 'maria@x.com'",
        'http.request.header.cookie': 'token=jwt',
      },
    });
    expect(span.name).toBe('GET /admin/usuarios');
    expect(span.attributes).toEqual({
      'http.response.status_code': 200,
      'url.full': 'https://api.x.com/admin/usuarios',
      'db.statement': 'SELECT 1 FROM usuario WHERE email = [redigido]',
    });
    expect(scrubSpan({ name: "SELECT * WHERE nome = 'Ana'" }).name).toBe(
      'SELECT * WHERE nome = [redigido]',
    );
  });

  it('scrubBreadcrumb descarta console e ui.*', () => {
    expect(scrubBreadcrumb({ category: 'console', message: 'x' })).toBeNull();
    expect(scrubBreadcrumb({ category: 'ui.input' })).toBeNull();
    expect(
      scrubBreadcrumb({
        category: 'navigation',
        data: { from: '/a?x=1', to: '/b#c' },
      }),
    ).toEqual({ category: 'navigation', data: { from: '/a', to: '/b' } });
  });

  it('sampleRate aceita só 0..1 e cai no padrão', () => {
    expect(sampleRate(undefined)).toBe(0);
    expect(sampleRate('')).toBe(0);
    expect(sampleRate('abc', 0.1)).toBe(0.1);
    expect(sampleRate('0.05')).toBe(0.05);
    expect(sampleRate('7')).toBe(1);
    expect(sampleRate('-1')).toBe(0);
  });
});
