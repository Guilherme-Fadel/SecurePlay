import { Logger } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { AdminAuditService } from '../../admin/admin-audit.service';
import { AcessoUsuarioService } from '../../usuario/acesso-usuario.service';
import { descreverErro, erroParaLog } from './erro-log';

const EMAIL = 'ana.souza@escola.test';
const NOME = 'Ana Beatriz Souza';

/** Erro do driver como o MySQL devolve: mensagem, query e parâmetros com dados pessoais. */
function erroDoBanco() {
  const driverError = Object.assign(
    new Error(`Duplicate entry '${EMAIL}' for key 'ux_usuario_email'`),
    { code: 'ER_DUP_ENTRY' },
  );
  return new QueryFailedError(
    'INSERT INTO admin_audit_event (detalhes) VALUES (?)',
    [JSON.stringify({ email: EMAIL, name: NOME })],
    driverError,
  );
}

function textoDosLogs(spies: jest.SpyInstance[]): string {
  const chamadas: unknown[] = spies.flatMap(
    (spy) => spy.mock.calls as unknown[],
  );
  return JSON.stringify(chamadas, (_chave, valor: unknown): unknown =>
    valor instanceof Error
      ? { message: valor.message, stack: valor.stack, ...valor }
      : valor,
  );
}

describe('erroParaLog', () => {
  it('descreve só nome e código, sem mensagem, query nem parâmetros', () => {
    const erro = erroDoBanco();
    expect(descreverErro(erro)).toEqual({
      nome: 'QueryFailedError',
      codigo: 'ER_DUP_ENTRY',
    });
    expect(erroParaLog(erro)).toBe('QueryFailedError (ER_DUP_ENTRY)');
    expect(erroParaLog(new Error(`falhou para ${EMAIL}`))).toBe('Error');
    expect(erroParaLog('texto solto')).toBe('Error');
    expect(erroParaLog(null)).toBe('Error');
  });
});

describe('logs sem dados pessoais', () => {
  let spies: jest.SpyInstance[];
  beforeEach(() => {
    spies = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map(
      (nivel) =>
        jest.spyOn(Logger.prototype, nivel).mockImplementation(() => undefined),
    );
  });
  afterEach(() => jest.restoreAllMocks());

  it('auditoria que falha ao gravar não registra e-mail nem nome dos detalhes', async () => {
    const service = new AdminAuditService({
      getRepository: () => ({
        save: jest.fn().mockRejectedValue(erroDoBanco()),
      }),
    } as never);

    await service.registrar({
      empresaId: 1,
      atorId: 2,
      acao: 'usuario.inativado',
      alvoTipo: 'usuario',
      alvoId: 3,
      detalhes: { email: EMAIL, name: NOME },
    });

    const logs = textoDosLogs(spies);
    expect(logs).toContain('QueryFailedError (ER_DUP_ENTRY)');
    expect(logs).not.toContain(EMAIL);
    expect(logs).not.toContain(NOME);
  });

  it('falha ao registrar o último acesso não leva a mensagem do banco ao log', async () => {
    const service = new AcessoUsuarioService({
      query: jest.fn().mockRejectedValue(erroDoBanco()),
    } as never);

    service.registrarUso(42);
    await new Promise((resolve) => setImmediate(resolve));

    const logs = textoDosLogs(spies);
    expect(logs).toContain('QueryFailedError');
    expect(logs).not.toContain(EMAIL);
  });
});
