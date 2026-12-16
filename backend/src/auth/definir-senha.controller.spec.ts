import { AuthService } from './auth.service';
import {
  DefinirSenhaController,
  LOGIN_DEPOIS_DA_SENHA_MENSAGEM,
} from './definir-senha.controller';
import { Role } from './roles.enum';

describe('Senha inicial pelo link do e-mail abre a sessão', () => {
  function setup(overrides: Record<string, unknown> = {}, mfaAplica = false) {
    const user = {
      id: 11,
      name: 'Aluna',
      email: 'aluna@example.test',
      active: true,
      role: Role.USER,
      email_verified_at: new Date(),
      password_change_required: false,
      session_version: 1,
      ...overrides,
    };
    const usuarioService = {
      getUsuarioById: jest.fn().mockResolvedValue(user),
      getUsuarioDados: jest.fn().mockResolvedValue({ userId: 11 }),
    };
    const jwtService = { sign: jest.fn().mockReturnValue('jwt') };
    const mfa = {
      appliesTo: jest.fn().mockReturnValue(mfaAplica),
      assertAvailableFor: jest.fn(),
    };
    const authService = new AuthService(
      usuarioService as never,
      jwtService as never,
      {} as never,
      { get: jest.fn() } as never,
      {} as never,
      { emit: jest.fn() } as never,
      {} as never,
      mfa as never,
    );
    const registrationService = {
      setPassword: jest.fn().mockResolvedValue({
        sucesso: true,
        mensagem: 'Senha definida com sucesso.',
        usuarioId: 11,
      }),
    };
    const controller = new DefinirSenhaController(
      registrationService as never,
      authService,
      usuarioService as never,
    );
    const res = { header: jest.fn(), setCookie: jest.fn() };
    const definir = () =>
      controller.setPassword(
        { token: 't'.repeat(43), password: 'nova-senha-segura' },
        res as never,
      );
    return { definir, res, jwtService, registrationService };
  }

  it('define a senha e já entrega o cookie de sessão, sem expor o id', async () => {
    const { definir, res, jwtService } = setup();
    const resposta = await definir();
    expect(jwtService.sign).toHaveBeenCalledTimes(1);
    expect(res.setCookie).toHaveBeenCalledWith(
      'token',
      'jwt',
      expect.objectContaining({ httpOnly: true }),
    );
    expect(res.header).toHaveBeenCalledWith(
      'Cache-Control',
      'private, no-store',
    );
    expect(resposta).toMatchObject({ sucesso: true, user: { userId: 11 } });
    expect(resposta).not.toHaveProperty('usuarioId');
    expect(resposta).not.toHaveProperty('token');
  });

  it('conta com MFA (gestão) não recebe sessão nem desafio: entra pelo login', async () => {
    const { definir, res, jwtService } = setup({ role: Role.TEACHER }, true);
    await expect(definir()).resolves.toEqual({
      sucesso: true,
      mensagem: LOGIN_DEPOIS_DA_SENHA_MENSAGEM,
      login_required: true,
    });
    expect(jwtService.sign).not.toHaveBeenCalled();
    expect(res.setCookie).not.toHaveBeenCalled();
  });

  it('conta inativa não recebe sessão', async () => {
    const { definir, res } = setup({ active: false });
    await expect(definir()).resolves.toMatchObject({ login_required: true });
    expect(res.setCookie).not.toHaveBeenCalled();
  });

  it('link inválido falha antes de qualquer sessão', async () => {
    const { definir, registrationService, res } = setup();
    registrationService.setPassword.mockRejectedValue(new Error('expirado'));
    await expect(definir()).rejects.toThrow('expirado');
    expect(res.setCookie).not.toHaveBeenCalled();
  });
});
