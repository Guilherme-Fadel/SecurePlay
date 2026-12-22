import { NotFoundException } from '@nestjs/common';
import { ConvitesService } from './convites.service';

describe('Administrative user detail', () => {
  function setup(record: Record<string, unknown> | null) {
    const repository = { findOne: jest.fn().mockResolvedValue(record) };
    const empresas = {
      findOne: jest
        .fn()
        .mockResolvedValue({ id: 2, nome: 'Escola Azul', logo_url: 'x' }),
    };
    const service = new ConvitesService(
      {} as never,
      repository as never,
      empresas as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { service, repository, empresas };
  }

  it('restricts lookup to the requested company and returns only public administrative fields', async () => {
    const { service, repository } = setup({
      id: 4,
      empresa_id: 2,
      name: 'Aluno',
      password: 'private',
      login_code: 'private-code',
    });
    const result = await service.obterUsuarioDaEmpresa(2, 4);
    expect(repository.findOne).toHaveBeenCalledWith({
      where: { id: 4, empresa_id: 2 },
    });
    expect(result).toMatchObject({
      id: 4,
      name: 'Aluno',
      login_method: 'school_code',
    });
    expect(result).not.toHaveProperty('password');
    expect(result).not.toHaveProperty('login_code');
  });

  it('includes only the id and name of the company the user is linked to', async () => {
    const { service, empresas } = setup({
      id: 4,
      empresa_id: 2,
      name: 'Aluno',
    });
    const result = await service.obterUsuarioDaEmpresa(2, 4);
    expect(empresas.findOne).toHaveBeenCalledWith({
      where: { id: 2 },
      select: { id: true, nome: true },
    });
    expect(result.empresa).toEqual({ id: 2, nome: 'Escola Azul' });
  });

  it('returns no company for an account without a link', async () => {
    const { service, empresas } = setup({ id: 4, empresa_id: null, name: 'X' });
    await expect(service.obterUsuarioDaEmpresa(2, 4)).resolves.toMatchObject({
      empresa: null,
    });
    expect(empresas.findOne).not.toHaveBeenCalled();
  });

  it('does not fall back to a global lookup when a user is absent from the company', async () => {
    const { service, repository } = setup(null);
    await expect(service.obterUsuarioDaEmpresa(2, 4)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(repository.findOne).toHaveBeenCalledTimes(1);
  });
});
