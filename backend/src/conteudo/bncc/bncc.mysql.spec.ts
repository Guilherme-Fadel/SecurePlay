import { AulaBncc } from './aula-bncc.entity';
import { BnccHabilidade } from './bncc-habilidade.entity';
import { Aula } from '../aula/aula.entity';
import { AulaVersao } from '../aula-versao/aula-versao.entity';
import { PlanoAulaVersao } from '../plano-aula/plano-aula-versao.entity';
import { planoVazio } from '../plano-aula/plano-aula.contrato';
import {
  construtorFixture,
  integracao,
} from '../admin-aulas/admin-aulas.fixture';

integracao('BNCC e planos de aula no MySQL', () => {
  const f = construtorFixture();
  let seq = 0;
  const codigo = (prefixo: string) =>
    `${prefixo}${Date.now().toString(36).toUpperCase()}${++seq}`;

  it('migração semeia as 10 competências gerais; código único; desativa sem apagar', async () => {
    const gerais = await f.source
      .getRepository(BnccHabilidade)
      .find({ where: { eixo: 'Competência geral' } });
    expect(gerais.map((h) => h.codigo).sort()).toEqual(
      Array.from({ length: 10 }, (_, i) => `CG${i + 1}`).sort(),
    );
    const lista = await f.bncc.listar({ busca: 'CG' });
    expect(
      lista.items.map((h) => h.codigo).filter((c) => /^CG\d+$/.test(c)),
    ).toEqual(Array.from({ length: 10 }, (_, i) => `CG${i + 1}`));

    const cod = codigo('EFT');
    const criada = await f.bncc.criar(f.admin.id, {
      codigo: ` ${cod.toLowerCase()} `,
      descricao: 'Habilidade de teste',
      eixo: 'Teste',
      ano_inicial: 3,
      ano_final: 5,
    });
    expect(criada).toMatchObject({ codigo: cod, ativo: true });
    await expect(
      f.bncc.criar(f.admin.id, { codigo: cod, descricao: 'Outra' }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      f.bncc.atualizar(f.admin.id, criada.id, { ano_final: 2 }),
    ).rejects.toMatchObject({ status: 400 });

    const inativa = await f.bncc.atualizar(f.admin.id, criada.id, {
      ativo: false,
    });
    expect(inativa.ativo).toBe(false);
    const ativas = await f.bncc.listar({ busca: cod });
    expect(ativas.total).toBe(0);
    const todas = await f.bncc.listar({ busca: cod, situacao: 'todas' });
    expect(todas.items.map((h) => h.id)).toEqual([criada.id]);
  });

  it('busca escapa curingas do LIKE', async () => {
    expect((await f.bncc.listar({ busca: '%' })).total).toBe(0);
    expect((await f.bncc.listar({ busca: 'CG1' })).total).toBeGreaterThan(0);
  });

  it('habilidades vão do rascunho para a versão publicada e voltam ao restaurar', async () => {
    const [a, b] = await Promise.all([
      f.bncc.criar(f.admin.id, { codigo: codigo('EFA'), descricao: 'A' }),
      f.bncc.criar(f.admin.id, { codigo: codigo('EFB'), descricao: 'B' }),
    ]);
    const { aula, rascunho } = await f.criar();
    const documento = f.documentoValido(aula.id);
    const salvo = await f.publicacao.salvarRascunho(f.admin.id, aula.id, {
      revisao: rascunho!.revisao,
      documento,
      bncc: [a.id, b.id],
    });
    expect(
      (await f.catalogo.detalhe(aula.id)).rascunho?.bncc.map((h) => h.id),
    ).toEqual(expect.arrayContaining([a.id, b.id]));

    // Sem `bncc` no corpo, o salvamento mantém as marcadas.
    const semLista = await f.publicacao.salvarRascunho(f.admin.id, aula.id, {
      revisao: salvo.revisao,
      documento,
    });
    await f.publicacao.publicar(f.admin.id, aula.id, {
      revisao: semLista.revisao,
    });
    const publicada = await f.source
      .getRepository(Aula)
      .findOneByOrFail({ id: aula.id });
    const marcas = await f.source
      .getRepository(AulaBncc)
      .find({ where: { aula_versao_id: publicada.versao_publicada_id! } });
    expect(marcas.map((m) => m.habilidade_id).sort()).toEqual(
      [a.id, b.id].sort(),
    );

    // Desativada depois de marcada: some do seletor, mas o rascunho novo
    // (que parte da versão no ar) continua com ela.
    await f.bncc.atualizar(f.admin.id, b.id, { ativo: false });
    await f.publicacao.salvarRascunho(f.admin.id, aula.id, {
      revisao: 0,
      documento,
    });
    const detalhe = await f.catalogo.detalhe(aula.id);
    expect(detalhe.rascunho?.bncc.map((h) => h.id).sort()).toEqual(
      [a.id, b.id].sort(),
    );
    expect(detalhe.publicada?.bncc).toHaveLength(2);

    // Desativada não entra numa aula que não a tinha.
    const outra = await f.criar();
    await expect(
      f.publicacao.salvarRascunho(f.admin.id, outra.aula.id, {
        revisao: outra.rascunho!.revisao,
        documento: f.documentoValido(outra.aula.id),
        bncc: [b.id],
      }),
    ).rejects.toMatchObject({ status: 400 });

    // Restaurar a versão 1 traz as habilidades dela de volta ao rascunho.
    await f.publicacao.salvarRascunho(f.admin.id, aula.id, {
      revisao: detalhe.rascunho!.revisao,
      documento,
      bncc: [],
    });
    expect((await f.catalogo.detalhe(aula.id)).rascunho?.bncc).toEqual([]);
    await f.publicacao.restaurar(f.admin.id, aula.id, 1);
    const rascunhoId = (
      await f.source.getRepository(AulaVersao).findOneByOrFail({
        aula_id: aula.id,
        status: 'rascunho' as never,
      })
    ).id;
    expect(
      (
        await f.source
          .getRepository(AulaBncc)
          .find({ where: { aula_versao_id: rascunhoId } })
      ).length,
    ).toBe(2);
  });

  it('plano de aula: rascunho com conflito de revisão, pendências e publicação numerada', async () => {
    const moduloId = f.modulo.id;
    const vazio = await f.planos.obter(moduloId);
    expect(vazio).toMatchObject({ rascunho: null, publicada: null });

    const chave = `modulos/${moduloId}/plano/0123456789abcdef01234567.pdf`;
    const documento = {
      ...planoVazio(),
      objetivo: 'Reconhecer golpes por mensagem.',
      roteiro: [
        { id: 'p1', titulo: 'Abertura', minutos: 10, descricao: '- Pergunte' },
      ],
      perguntas: ['O que você faria?'],
      materiais: [{ id: 'm1', nome: 'Cartões', arquivo: chave }],
      bncc: [
        (
          await f.source
            .getRepository(BnccHabilidade)
            .findOneByOrFail({ codigo: 'CG5' })
        ).id,
      ],
    };
    const primeiro = await f.planos.salvarRascunho(f.admin.id, moduloId, {
      revisao: 0,
      documento,
    });
    await expect(
      f.planos.salvarRascunho(f.admin.id, moduloId, { revisao: 0, documento }),
    ).rejects.toMatchObject({ status: 409 });
    // Arquivo ainda não enviado: publicação recusada.
    await expect(
      f.planos.publicar(f.admin.id, moduloId, { revisao: primeiro.revisao }),
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      f.planos.salvarRascunho(f.admin.id, moduloId, {
        revisao: primeiro.revisao,
        documento: {
          ...documento,
          materiais: [
            { id: 'm1', nome: 'x', arquivo: 'modulos/999999/plano/a.pdf' },
          ],
        },
      }),
    ).rejects.toMatchObject({ status: 400 });

    f.noS3(chave.replace('.pdf', '.webp'));
    const comImagem = `modulos/${moduloId}/plano/0123456789abcdef01234567.webp`;
    const segundo = await f.planos.salvarRascunho(f.admin.id, moduloId, {
      revisao: primeiro.revisao,
      documento: {
        ...documento,
        materiais: [{ id: 'm1', nome: 'Cartões', arquivo: comImagem }],
      },
    });
    expect(segundo.pendencias).toEqual([]);
    expect(
      await f.planos.publicar(f.admin.id, moduloId, {
        revisao: segundo.revisao,
      }),
    ).toEqual({ numero: 1 });

    const terceiro = await f.planos.salvarRascunho(f.admin.id, moduloId, {
      revisao: 0,
      documento: { ...documento, materiais: [] },
    });
    expect(
      await f.planos.publicar(f.admin.id, moduloId, {
        revisao: terceiro.revisao,
      }),
    ).toEqual({ numero: 2 });
    const versoes = await f.source
      .getRepository(PlanoAulaVersao)
      .find({ where: { modulo_id: moduloId }, order: { numero: 'ASC' } });
    expect(versoes.map((v) => [v.numero, v.status])).toEqual([
      [1, 'arquivada'],
      [2, 'publicada'],
    ]);
    const lido = await f.planos.obter(moduloId);
    expect(lido.rascunho).toBeNull();
    expect(lido.publicada?.bncc.map((h) => h.codigo)).toEqual(['CG5']);
  });

  it('material do plano: chave gerada no servidor, só PDF e imagem', async () => {
    const r = await f.planos.presignMaterial(f.modulo.id, 'application/pdf');
    expect(r.chave).toMatch(
      new RegExp(`^modulos/${f.modulo.id}/plano/[0-9a-f]{24}\\.pdf$`),
    );
    expect(r.limiteBytes).toBe(10 * 1024 * 1024);
    await expect(
      f.planos.presignMaterial(f.modulo.id, 'text/html'),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      f.planos.presignMaterial(999_999_999, 'application/pdf'),
    ).rejects.toMatchObject({ status: 404 });
  });
});
