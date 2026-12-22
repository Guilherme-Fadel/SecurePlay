import * as bcrypt from 'bcrypt';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { AuthService, TIMING_DUMMY_HASH } from './auth.service';
import { senhaInutilizavel, senhaUtilizavel } from './senha-inutilizavel';
import { UsuarioService } from '../usuario/usuario.service';
import { Role } from './roles.enum';

jest.mock('bcrypt', () => {
  const actual = jest.requireActual<typeof import('bcrypt')>('bcrypt');
  return { ...actual, compare: jest.fn(actual.compare) };
});

const compare = bcrypt.compare as unknown as jest.Mock;

function authWith(user: unknown) {
  return new AuthService(
    { getUsuarioByLoginIdentifier: jest.fn().mockResolvedValue(user) } as never,
    { sign: jest.fn() } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {
      reserveAttempt: jest.fn().mockResolvedValue(undefined),
      reset: jest.fn().mockResolvedValue(undefined),
    } as never,
  );
}

describe('senha inutilizável (conta ainda sem senha)', () => {
  beforeEach(() => compare.mockClear());

  it('não é hash bcrypt, varia entre contas e bcrypt.compare devolve falso sem exceção', async () => {
    const a = senhaInutilizavel();
    const b = senhaInutilizavel();
    expect(a).not.toBe(b);
    expect(a.startsWith('!')).toBe(true);
    expect(senhaUtilizavel(a)).toBe(false);
    await expect(bcrypt.compare(a, a)).resolves.toBe(false);
    await expect(bcrypt.compare('', a)).resolves.toBe(false);
  });

  it('reconhece só hashes bcrypt bem formados', async () => {
    expect(senhaUtilizavel(TIMING_DUMMY_HASH)).toBe(true);
    expect(senhaUtilizavel(await bcrypt.hash('x', 4))).toBe(true);
    for (const valor of [null, undefined, '', '!', '$2b$10$curto', 'texto'])
      expect(senhaUtilizavel(valor)).toBe(false);
  });

  it('login recusa qualquer senha, inclusive o próprio valor guardado, pagando o bcrypt fictício', async () => {
    const password = senhaInutilizavel();
    const auth = authWith({ id: 7, active: true, password });
    for (const tentativa of [password, password.slice(1), '', 'qualquer-1'])
      await expect(
        auth.verifyCredentials('SP-0123456789ABCDEF', tentativa),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(compare).toHaveBeenCalledTimes(4);
    for (const [, hash] of compare.mock.calls as [string, string][])
      expect(hash).toBe(TIMING_DUMMY_HASH);
  });

  it('depois de definir a senha (hash bcrypt) o login volta a conferir', async () => {
    const password = await bcrypt.hash('nova-senha-1', 4);
    const auth = authWith({ id: 7, active: true, password });
    await expect(
      auth.verifyCredentials('SP-0123456789ABCDEF', 'nova-senha-1'),
    ).resolves.toMatchObject({ user: { id: 7 } });
  });

  it('troca de senha logada também recusa a senha atual de conta sem senha', async () => {
    const usuario = {
      id: 7,
      active: true,
      session_version: 1,
      role: Role.USER,
      password_change_required: false,
      password: senhaInutilizavel(),
    };
    const service = Object.create(UsuarioService.prototype) as UsuarioService;
    Object.assign(service, {
      getUsuarioById: jest.fn().mockResolvedValue(usuario),
    });
    await expect(
      service.changePassword(
        7,
        {
          currentPassword: usuario.password,
          newPassword: 'nova-senha-1',
        },
        1,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
