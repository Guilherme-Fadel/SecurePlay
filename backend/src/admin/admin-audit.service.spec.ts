import { AdminService } from './admin.service';

describe('AdminService.listarAuditoriaDaEmpresa', () => {
  it('pagina o histórico e expõe o responsável sem carregar dados desnecessários', async () => {
    const consulta = {
      leftJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      offset: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([
        [{
          id: 8,
          created_at: new Date('2026-09-21T12:00:00.000Z'),
          alterado_por_id: 3,
          anterior: { rankingEnabled: false },
          atual: { rankingEnabled: true },
        }],
        1,
      ]),
    };
    const repository = { createQueryBuilder: jest.fn().mockReturnValue(consulta) };
    const service = new AdminService(
      {} as never,
      { find: jest.fn().mockResolvedValue([{ id: 3, name: 'Admin', email: 'admin@secureplay.test' }]) } as never,
      { getRepository: jest.fn().mockReturnValue(repository) } as never,
      {} as never,
    );

    await expect(service.listarAuditoriaDaEmpresa(4, { page: 1, pageSize: 25 })).resolves.toEqual({
      items: [{
        id: 8,
        created_at: new Date('2026-09-21T12:00:00.000Z'),
        alterado_por: { id: 3, name: 'Admin', email: 'admin@secureplay.test' },
        configuracoes_alteradas: 1,
      }],
      page: 1,
      pageSize: 25,
      total: 1,
      totalPages: 1,
    });
    expect(consulta.where).toHaveBeenCalledWith('audit.empresa_id = :empresaId', { empresaId: 4 });
    expect(consulta.orderBy).toHaveBeenCalledWith('audit.created_at', 'DESC');
    expect(consulta.offset).toHaveBeenCalledWith(0);
    expect(consulta.limit).toHaveBeenCalledWith(25);

    await service.listarAuditoriaDaEmpresa(4, { page: 2, pageSize: 25, ordenar: 'actor', direcao: 'asc' });
    expect(consulta.orderBy).toHaveBeenLastCalledWith('(autor.name) IS NULL', 'ASC');
    expect(consulta.addOrderBy).toHaveBeenCalledWith('autor.name', 'ASC');
    expect(consulta.addOrderBy).toHaveBeenLastCalledWith('audit.id', 'ASC');
    expect(consulta.offset).toHaveBeenLastCalledWith(25);
  });
});
