import { Modulo } from '../modulo/modulo.entity';
import { AdminAuditEvent } from '../../admin/entities/admin-audit-event.entity';
import { construtorFixture, integracao } from './admin-aulas.fixture';

integracao('construtor de módulos no MySQL', () => {
  const f = construtorFixture();

  it('cria módulo oculto no fim da trilha, com texto limpo e auditoria', async () => {
    const criado = await f.modulos.criar(f.admin.id, {
      title: 'Golpes no celular',
      description: 'Mensagens e apps',
      category: 'Golpes',
      learning_path: 'trilha-fixture',
      arte: 'galeria:module-phishing',
    });
    expect(criado).toMatchObject({
      active: false,
      learning_path: 'trilha-fixture',
      arte: 'galeria:module-phishing',
      xp_total: 0,
    });
    const eventos = await f.source
      .getRepository(AdminAuditEvent)
      .find({ where: { alvo_id: criado.id, alvo_tipo: 'modulo' } });
    expect(eventos.map((e) => e.acao)).toEqual(['modulo.criado']);
  });

  it('recusa HTML, arte com URL e arte de outro módulo', async () => {
    await expect(
      f.modulos.criar(f.admin.id, { title: '<img src=x onerror=alert(1)>' }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      f.modulos.atualizar(f.admin.id, f.modulo.id, {
        arte: 'https://evil.test/a.png',
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      f.modulos.atualizar(f.admin.id, f.modulo.id, {
        arte: `modulos/${f.modulo.id + 1}/arte/0123456789abcdef01234567.png`,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('aceita arte enviada só se o arquivo existe no bucket', async () => {
    const chave = `modulos/${f.modulo.id}/arte/0123456789abcdef01234567.webp`;
    await expect(
      f.modulos.atualizar(f.admin.id, f.modulo.id, { arte: chave }),
    ).rejects.toMatchObject({ status: 400 });
    f.noS3(chave);
    const salvo = await f.modulos.atualizar(f.admin.id, f.modulo.id, {
      arte: chave,
    });
    expect(salvo).toMatchObject({
      arte: chave,
      arte_url: `https://s3.test/${chave}`,
    });
  });

  it('XP do módulo acompanha as aulas', async () => {
    await f.criar();
    const modulo = await f.source
      .getRepository(Modulo)
      .findOneByOrFail({ id: f.modulo.id });
    expect(modulo.xp_total).toBe(50);
  });

  it('só exclui módulo vazio', async () => {
    await expect(
      f.modulos.excluir(f.admin.id, f.modulo.id),
    ).rejects.toMatchObject({ status: 409 });
    const vazio = await f.modulos.criar(f.admin.id, { title: 'Vazio' });
    await f.modulos.excluir(f.admin.id, vazio.id);
    expect(
      await f.source.getRepository(Modulo).findOneBy({ id: vazio.id }),
    ).toBeNull();
  });
});
