import { Aula } from '../aula/aula.entity';
import { AulaVersao } from '../aula-versao/aula-versao.entity';
import { construtorFixture, integracao } from './admin-aulas.fixture';

integracao('construtor de aulas no MySQL: publicação', () => {
  const f = construtorFixture();

  it('não publica com pendências nem com arquivo que não está no S3', async () => {
    const { aula, rascunho } = await f.criar();
    await expect(
      f.publicacao.publicar(f.admin.id, aula.id, {
        revisao: rascunho!.revisao,
      }),
    ).rejects.toMatchObject({ status: 422 });
    const doc = f.documentoValido(aula.id);
    const bloco = doc.etapas[0].blocos[1] as { arquivo: string };
    bloco.arquivo = bloco.arquivo.replace(
      '0123456789abcdef01234567',
      'ffffffffffffffffffffffff',
    );
    const { revisao } = await f.publicacao.salvarRascunho(f.admin.id, aula.id, {
      revisao: rascunho!.revisao,
      documento: doc,
    });
    await expect(
      f.publicacao.publicar(f.admin.id, aula.id, { revisao }),
    ).rejects.toMatchObject({
      status: 422,
      response: {
        pendencias: [
          {
            caminho: 'etapas[0].blocos[1].arquivo',
            mensagem: 'Arquivo não encontrado. Envie de novo.',
          },
        ],
      },
    });
    expect(
      (await f.source.getRepository(Aula).findOneByOrFail({ id: aula.id }))
        .active,
    ).toBe(false);
  });

  it('prévia troca chaves por URLs; restaurar devolve uma versão para o rascunho', async () => {
    const { aula, rascunho } = await f.criar();
    const doc = f.documentoValido(aula.id);
    const { revisao } = await f.publicacao.salvarRascunho(f.admin.id, aula.id, {
      revisao: rascunho!.revisao,
      documento: doc,
    });
    const previa = await f.publicacao.previa(aula.id);
    expect(JSON.stringify(previa.documento)).not.toContain('"arquivo"');
    expect(JSON.stringify(previa.documento)).toContain('https://s3.test/');
    await f.publicacao.publicar(f.admin.id, aula.id, { revisao });
    expect((await f.catalogo.detalhe(aula.id)).rascunho).toBeNull();
    await f.publicacao.restaurar(f.admin.id, aula.id, 1);
    expect(
      (await f.catalogo.detalhe(aula.id)).rascunho?.documento.quiz[0].id,
    ).toBe('q1');
  });

  it('exclui só aula nunca publicada; reordena exigindo todas as aulas do módulo', async () => {
    const { aula, rascunho } = await f.criar();
    const antiga = await f.source
      .getRepository(Aula)
      .findOneByOrFail({ modulo_id: f.modulo.id, title: 'Aula antiga' });
    await expect(
      f.catalogo.reordenar(f.admin.id, f.modulo.id, { aulaIds: [aula.id] }),
    ).rejects.toMatchObject({ status: 400 });
    await f.catalogo.reordenar(f.admin.id, f.modulo.id, {
      aulaIds: [aula.id, antiga.id],
    });
    expect(
      (await f.source.getRepository(Aula).findOneByOrFail({ id: aula.id }))
        .order,
    ).toBe(1);

    const { revisao } = await f.publicacao.salvarRascunho(f.admin.id, aula.id, {
      revisao: rascunho!.revisao,
      documento: f.documentoValido(aula.id),
    });
    await f.publicacao.publicar(f.admin.id, aula.id, { revisao });
    await expect(f.catalogo.excluir(f.admin.id, aula.id)).rejects.toMatchObject(
      {
        status: 409,
      },
    );
    const outra = await f.criar();
    await f.catalogo.excluir(f.admin.id, outra.aula.id);
    expect(
      await f.source
        .getRepository(AulaVersao)
        .countBy({ aula_id: outra.aula.id }),
    ).toBe(0);
  });

  it('gera chave de mídia aleatória dentro da pasta da aula', async () => {
    const { aula } = await f.criar();
    const a = await f.catalogo.presignMidia(aula.id, {
      tipo: 'video',
      contentType: 'video/mp4',
    });
    const b = await f.catalogo.presignMidia(aula.id, {
      tipo: 'imagem',
      contentType: 'image/webp',
    });
    expect(a.chave).toMatch(
      new RegExp(
        `^modulos/${f.modulo.id}/aulas/${aula.id}/midia/[0-9a-f]{24}\\.mp4$`,
      ),
    );
    expect(b.chave).toMatch(/\.webp$/);
    await expect(
      f.catalogo.presignMidia(aula.id, {
        tipo: 'video',
        contentType: 'image/png',
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
});
