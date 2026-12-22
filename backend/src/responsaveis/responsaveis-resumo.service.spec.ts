import { Logger } from '@nestjs/common';
import { ResponsaveisEnvioService } from './responsaveis-envio.service';
import { ResponsaveisResumoService } from './responsaveis-resumo.service';
import { bancoFalso, repositorio } from './responsaveis-banco.fake-spec';
import { gerarToken, hashToken, tokenDescadastro } from './responsaveis-regras';
import { OrcamentoEmailEsgotado } from '../registration/email-orcamento';

jest.mock('./responsaveis-dados', () => ({
  carregarAluno: jest.fn((_m: unknown, id: number) =>
    Promise.resolve(
      id === 99
        ? null
        : { id, primeiro_nome: 'Ana', escola: 'Escola', turma: null },
    ),
  ),
  resumoDoPeriodo: jest.fn().mockResolvedValue({
    aulas_concluidas: 1,
    jogos_jogados: 2,
    xp_ganho: 30,
    tarefas_feitas: 0,
    tarefas_atrasadas: 0,
    medalha_desafio: null,
    certificados_novos: [],
  }),
}));

// Segunda 07/12/2026 10:00 em Brasília: resume a semana de 30/11.
const SEGUNDA = new Date('2026-12-07T13:00:00Z');
const TERCA = new Date('2026-12-08T13:00:00Z');

function responsavel(id: number, extra: Record<string, unknown> = {}) {
  const chave = gerarToken();
  return {
    id,
    aluno_id: 7,
    empresa_id: 3,
    email: `responsavel${id}@exemplo.com`,
    status: 'confirmado',
    descadastro_chave: chave,
    descadastro_token_hash: hashToken(tokenDescadastro(chave)),
    ultimo_resumo_semana: null,
    ultimo_resumo_em: null,
    confirmacao_enviada_em: new Date(),
    ...extra,
  };
}

function montar(linhas: Array<Record<string, unknown>>, cota = 80) {
  process.env.JWT_SECRET = 'segredo-de-teste';
  process.env.EMAIL_RESPONSAVEIS_DAILY_LIMIT = String(cota);
  const tabelas = {
    ResponsavelAluno: repositorio(linhas),
    ResponsavelRelatorioLink: repositorio([]),
  };
  const { dataSource } = bancoFalso(tabelas);
  const contadores = new Map<string, number>();
  const redis = {
    incrBy: jest.fn((chave: string, n: number) => {
      contadores.set(chave, (contadores.get(chave) ?? 0) + n);
      return Promise.resolve(contadores.get(chave)!);
    }),
  };
  const email = {
    sendComposed: jest.fn().mockResolvedValue(undefined),
    siteUrl: (caminho: string, fragmento?: string) =>
      `https://secureplaybr.com${caminho}${fragmento ? `#${fragmento}` : ''}`,
  };
  const envio = new ResponsaveisEnvioService(
    dataSource as never,
    email as never,
    redis as never,
  );
  const agendador = { registrar: jest.fn() };
  const resumo = new ResponsaveisResumoService(
    dataSource as never,
    email as never,
    envio,
    agendador as never,
  );
  return { resumo, envio, tabelas, email, redis, agendador };
}

describe('resumo semanal dos responsáveis', () => {
  let logs: string[];
  beforeEach(() => {
    logs = [];
    jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation((m: unknown) => void logs.push(String(m)));
    jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation((m: unknown) => void logs.push(String(m)));
  });
  afterEach(() => jest.restoreAllMocks());

  it('registra o job no agendador existente', () => {
    const { resumo, agendador } = montar([]);
    resumo.onModuleInit();
    expect(agendador.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ nome: 'responsaveis' }),
    );
  });

  it('antes de segunda 09:00 não manda nada', async () => {
    const { resumo, email } = montar([responsavel(1)]);
    const balanco = await resumo.enviarResumos(
      new Date('2026-12-07T11:30:00Z'),
    );
    expect(balanco.semana).toBeNull();
    expect(email.sendComposed).not.toHaveBeenCalled();
  });

  it('um por responsável confirmado e por semana: a segunda rodada não repete', async () => {
    const { resumo, email, tabelas } = montar([
      responsavel(1),
      responsavel(2, { status: 'pendente' }),
      responsavel(3, { status: 'descadastrado' }),
      responsavel(4, { ultimo_resumo_semana: '2026-11-23' }),
    ]);
    const primeira = await resumo.enviarResumos(SEGUNDA);
    expect(primeira).toMatchObject({
      semana: '2026-11-30',
      enviados: 2,
      adiados: 0,
    });
    const chamadas = email.sendComposed.mock.calls as Array<
      [string, unknown, string]
    >;
    expect(chamadas.map((c) => c[0])).toEqual([
      'responsavel1@exemplo.com',
      'responsavel4@exemplo.com',
    ]);
    expect(chamadas[0][2]).toBe('responsavel-resumo-1-2026-11-30');
    expect(tabelas.ResponsavelAluno.linhas[0].ultimo_resumo_semana).toBe(
      '2026-11-30',
    );
    // Cada e-mail leva um link novo do relatório (14 dias), guardado como hash.
    expect(tabelas.ResponsavelRelatorioLink.linhas).toHaveLength(2);
    const segunda = await resumo.enviarResumos(TERCA);
    expect(segunda.enviados).toBe(0);
    expect(email.sendComposed).toHaveBeenCalledTimes(2);
  });

  it('respeita o limite diário: o resto sai no dia seguinte, e o log só tem contagens', async () => {
    const linhas = [1, 2, 3, 4, 5].map((id) => responsavel(id));
    const { resumo, email } = montar(linhas, 2);
    const hoje = await resumo.enviarResumos(SEGUNDA);
    expect(hoje).toMatchObject({ enviados: 2, adiados: 3 });
    const amanha = await resumo.enviarResumos(TERCA);
    expect(amanha).toMatchObject({ enviados: 2, adiados: 1 });
    expect(email.sendComposed).toHaveBeenCalledTimes(4);
    expect(logs.join('\n')).toContain(
      '2 enviados, 3 adiados pelo limite diário',
    );
    expect(logs.join('\n')).not.toMatch(/@|exemplo/);
  });

  it('falha no envio desfaz a marca da semana e apaga o link para tentar de novo', async () => {
    const { resumo, email, tabelas } = montar([responsavel(1)]);
    email.sendComposed.mockRejectedValueOnce(new Error('Resend 500'));
    const balanco = await resumo.enviarResumos(SEGUNDA);
    expect(balanco).toMatchObject({ enviados: 0, falhas: 1 });
    expect(tabelas.ResponsavelAluno.linhas[0].ultimo_resumo_semana).toBeNull();
    expect(tabelas.ResponsavelRelatorioLink.linhas).toHaveLength(0);
    expect(logs.join('\n')).not.toContain('exemplo.com');
    await expect(resumo.enviarResumos(SEGUNDA)).resolves.toMatchObject({
      enviados: 1,
    });
  });

  it('orçamento global esgotado: desfaz a marca, para a rodada e não conta falha', async () => {
    const { resumo, email, tabelas } = montar([responsavel(1), responsavel(2)]);
    email.sendComposed.mockRejectedValueOnce(
      new OrcamentoEmailEsgotado('resumo'),
    );
    const balanco = await resumo.enviarResumos(SEGUNDA);
    expect(balanco).toMatchObject({ enviados: 0, falhas: 0, adiados: 2 });
    expect(email.sendComposed).toHaveBeenCalledTimes(1);
    expect(tabelas.ResponsavelAluno.linhas[0].ultimo_resumo_semana).toBeNull();
    expect(tabelas.ResponsavelRelatorioLink.linhas).toHaveLength(0);
    await resumo.enviarResumos(TERCA);
    // O resumo é da categoria `resumo` do orçamento global.
    expect((email.sendComposed.mock.calls[1] as unknown[])[4]).toBe('resumo');
  });

  it('confirmação sem orçamento global volta para a fila como sem cota', async () => {
    const { envio, email, tabelas } = montar([
      responsavel(1, { status: 'pendente', confirmacao_enviada_em: null }),
    ]);
    email.sendComposed.mockRejectedValueOnce(
      new OrcamentoEmailEsgotado('transacional'),
    );
    await expect(envio.enviarConfirmacao(1)).resolves.toBe('sem_cota');
    expect(tabelas.ResponsavelAluno.linhas[0]).toMatchObject({
      confirmacao_enviada_em: null,
      confirmacao_token_hash: null,
    });
    // Confirmação usa a categoria resumo: respeita a reserva de senha, convite e MFA.
    expect((email.sendComposed.mock.calls[0] as unknown[])[4]).toBe('resumo');
  });

  it('aluno inativo ou anonimizado: marca a semana sem e-mail e sem gastar cota', async () => {
    const { resumo, email, redis, tabelas } = montar([
      responsavel(1, { aluno_id: 99 }),
    ]);
    const balanco = await resumo.enviarResumos(SEGUNDA);
    expect(balanco).toMatchObject({ enviados: 0, ignorados: 1 });
    expect(email.sendComposed).not.toHaveBeenCalled();
    expect(redis.incrBy).not.toHaveBeenCalled();
    expect(tabelas.ResponsavelAluno.linhas[0].ultimo_resumo_semana).toBe(
      '2026-11-30',
    );
  });

  it('sem Redis não envia (a fila espera a próxima rodada)', async () => {
    const { resumo, email, redis } = montar([responsavel(1)]);
    redis.incrBy.mockRejectedValue(new Error('offline'));
    const balanco = await resumo.enviarResumos(SEGUNDA);
    expect(balanco).toMatchObject({ enviados: 0, adiados: 1 });
    expect(email.sendComposed).not.toHaveBeenCalled();
  });
});

describe('confirmações na fila', () => {
  it('rodada manda as confirmações pendentes dentro da cota e limpa links vencidos', async () => {
    const { resumo, email, tabelas } = montar(
      [
        responsavel(1, { status: 'pendente', confirmacao_enviada_em: null }),
        responsavel(2, { status: 'pendente', confirmacao_enviada_em: null }),
      ],
      1,
    );
    const quarta = new Date('2026-12-09T13:00:00Z');
    tabelas.ResponsavelRelatorioLink.linhas.push(
      { id: 1, expira_em: new Date(quarta.getTime() - 1000) },
      { id: 2, expira_em: new Date(quarta.getTime() + 60000) },
    );
    await resumo.rodada(quarta);
    expect(email.sendComposed).toHaveBeenCalledTimes(1);
    expect(
      tabelas.ResponsavelAluno.linhas[0].confirmacao_enviada_em,
    ).toBeInstanceOf(Date);
    expect(
      tabelas.ResponsavelAluno.linhas[1].confirmacao_enviada_em,
    ).toBeNull();
    expect(tabelas.ResponsavelRelatorioLink.linhas.map((l) => l.id)).toEqual([
      2,
    ]);
  });

  it('escola no limite diário é pulada e não trava as confirmações das outras', async () => {
    process.env.EMAIL_RESPONSAVEIS_ESCOLA_DAILY_LIMIT = '2';
    try {
      const pendentes = Array.from({ length: 150 }, (_, i) =>
        responsavel(i + 1, {
          status: 'pendente',
          confirmacao_enviada_em: null,
          empresa_id: i < 140 ? 3 : 4,
        }),
      );
      const { envio, email } = montar(pendentes);
      const enviadas = await envio.enviarConfirmacoesNaFila(
        new Date('2026-12-09T13:00:00Z'),
      );
      expect(enviadas).toBe(4);
      const destinos = (email.sendComposed.mock.calls as Array<[string]>).map(
        (c) => c[0],
      );
      expect(destinos).toEqual([
        'responsavel1@exemplo.com',
        'responsavel2@exemplo.com',
        'responsavel141@exemplo.com',
        'responsavel142@exemplo.com',
      ]);
    } finally {
      delete process.env.EMAIL_RESPONSAVEIS_ESCOLA_DAILY_LIMIT;
    }
  });

  it('confirmação acima do limite da escola fica na fila sem token', async () => {
    process.env.EMAIL_RESPONSAVEIS_ESCOLA_DAILY_LIMIT = '1';
    try {
      const { envio, email, tabelas } = montar([
        responsavel(1, { status: 'pendente', confirmacao_enviada_em: null }),
        responsavel(2, { status: 'pendente', confirmacao_enviada_em: null }),
      ]);
      await expect(envio.enviarConfirmacao(1)).resolves.toBe('enviada');
      await expect(envio.enviarConfirmacao(2)).resolves.toBe('adiada');
      expect(email.sendComposed).toHaveBeenCalledTimes(1);
      // Confirmação é mensagem única: sem List-Unsubscribe (vai para Promoções no Gmail).
      expect((email.sendComposed.mock.calls[0] as unknown[])[3]).toEqual({});
      expect(
        tabelas.ResponsavelAluno.linhas[1].confirmacao_enviada_em,
      ).toBeNull();
      expect(
        tabelas.ResponsavelAluno.linhas[1].confirmacao_token_hash,
      ).toBeFalsy();
    } finally {
      delete process.env.EMAIL_RESPONSAVEIS_ESCOLA_DAILY_LIMIT;
    }
  });

  it('falha no envio da confirmação devolve à fila sem token válido', async () => {
    const { envio, email, tabelas } = montar([
      responsavel(1, { status: 'pendente', confirmacao_enviada_em: null }),
    ]);
    email.sendComposed.mockRejectedValueOnce(new Error('falhou'));
    await expect(envio.enviarConfirmacao(1)).resolves.toBe('falhou');
    expect(tabelas.ResponsavelAluno.linhas[0]).toMatchObject({
      confirmacao_enviada_em: null,
      confirmacao_token_hash: null,
    });
  });
});
