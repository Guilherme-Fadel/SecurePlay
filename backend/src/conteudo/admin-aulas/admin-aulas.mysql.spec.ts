import { Aula, AulaType, FormatoConteudo } from '../aula/aula.entity';
import { AulaQuiz } from '../aula-quiz/aula-quiz.entity';
import { AulaVersao, StatusVersao } from '../aula-versao/aula-versao.entity';
import { AdminAuditEvent } from '../../admin/entities/admin-audit-event.entity';
import { construtorFixture, integracao } from './admin-aulas.fixture';

integracao('construtor de aulas no MySQL: criação e rascunho', () => {
  const f = construtorFixture();

  it('cria aula oculta, no formato de blocos, com rascunho do modelo e na posição pedida', async () => {
    const criada = await f.criar(1);
    expect(criada.aula).toMatchObject({
      active: false,
      formato_conteudo: FormatoConteudo.BLOCOS,
      order: 1,
    });
    expect(criada.rascunho?.revisao).toBe(1);
    expect(criada.rascunho?.documento.etapas.map((e) => e.id)).toEqual([
      'entenda',
      'situacao',
      'como-agir',
      'reflita',
    ]);
    expect(criada.pendencias.length).toBeGreaterThan(0);
    const antiga = await f.source
      .getRepository(Aula)
      .findOneByOrFail({ modulo_id: f.modulo.id, title: 'Aula antiga' });
    expect(antiga.order).toBe(2);
    const eventos = await f.source
      .getRepository(AdminAuditEvent)
      .find({ where: { alvo_id: criada.aula.id, alvo_tipo: 'aula' } });
    expect(eventos.map((e) => e.acao)).toEqual(['aula.criada']);
  });

  it('recusa HTML no título e documento com mídia de outra aula', async () => {
    await expect(
      f.catalogo.criarAula(f.admin.id, {
        modulo_id: f.modulo.id,
        title: '<img src=x onerror=alert(1)>',
        type: AulaType.TEXTO,
      }),
    ).rejects.toMatchObject({ status: 400 });
    const { aula, rascunho } = await f.criar();
    const doc = f.documentoValido(aula.id);
    const bloco = doc.etapas[0].blocos[1] as { arquivo: string };
    bloco.arquivo = bloco.arquivo.replace(
      `/aulas/${aula.id}/`,
      `/aulas/${aula.id + 1}/`,
    );
    await expect(
      f.publicacao.salvarRascunho(f.admin.id, aula.id, {
        revisao: rascunho!.revisao,
        documento: doc,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('salva com controle de revisão e recusa revisão velha', async () => {
    const { aula, rascunho } = await f.criar();
    const salvo = await f.publicacao.salvarRascunho(f.admin.id, aula.id, {
      revisao: rascunho!.revisao,
      documento: f.documentoValido(aula.id),
    });
    expect(salvo).toMatchObject({ revisao: 2, pendencias: [] });
    await expect(
      f.publicacao.salvarRascunho(f.admin.id, aula.id, {
        revisao: 1,
        documento: f.documentoValido(aula.id),
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('publica, grava o quiz com chave e explicação e arquiva a versão anterior', async () => {
    const { aula, rascunho } = await f.criar();
    const doc = f.documentoValido(aula.id);
    const { revisao } = await f.publicacao.salvarRascunho(f.admin.id, aula.id, {
      revisao: rascunho!.revisao,
      documento: doc,
    });
    expect(
      await f.publicacao.publicar(f.admin.id, aula.id, { revisao }),
    ).toEqual({
      numero: 1,
    });

    const publicada = await f.source
      .getRepository(Aula)
      .findOneByOrFail({ id: aula.id });
    expect(publicada.active).toBe(true);
    const quiz1 = await f.source
      .getRepository(AulaQuiz)
      .findOneByOrFail({ aula_id: aula.id });
    expect(quiz1).toMatchObject({
      chave: 'q1',
      correct_index: 1,
      explicacao: 'O endereço revela o site.',
    });

    // Nova edição: muda o texto da pergunta; o id da linha do quiz se mantém.
    doc.quiz[0].pergunta = 'O que conferir primeiro?';
    const novo = await f.publicacao.salvarRascunho(f.admin.id, aula.id, {
      revisao: 0,
      documento: doc,
    });
    expect(
      await f.publicacao.publicar(f.admin.id, aula.id, {
        revisao: novo.revisao,
      }),
    ).toEqual({ numero: 2 });
    const quiz2 = await f.source
      .getRepository(AulaQuiz)
      .find({ where: { aula_id: aula.id } });
    expect(quiz2).toHaveLength(1);
    expect(quiz2[0]).toMatchObject({
      id: quiz1.id,
      text: 'O que conferir primeiro?',
    });

    const versoes = await f.publicacao.versoes(aula.id);
    expect(versoes.map((v) => [v.numero, v.status])).toEqual([
      [2, StatusVersao.PUBLICADA],
      [1, StatusVersao.ARQUIVADA],
    ]);
    const final = await f.source
      .getRepository(Aula)
      .findOneByOrFail({ id: aula.id });
    const ponteiro = await f.source
      .getRepository(AulaVersao)
      .findOneByOrFail({ id: final.versao_publicada_id! });
    expect(ponteiro.numero).toBe(2);
  });
});
