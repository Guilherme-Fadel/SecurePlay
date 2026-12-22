import { Logger } from '@nestjs/common';
import { OrcamentoEmailEsgotado } from '../registration/email-orcamento';
import type { ComposedEmail } from '../registration/email.service';
import {
  RelatoriosEmailService,
  MAX_TENTATIVAS,
} from './relatorios-email.service';
import { RelatoriosEmailPreferenciasService } from './relatorios-email-preferencias.service';
import { bancoDosRelatorios, emailFalso } from './relatorios-email.fake-spec';
import { hashToken } from '../responsaveis/responsaveis-regras';
import { tokenDescadastro } from './relatorios-email-regras';

type Pessoa = {
  id: number;
  name: string;
  nickname: string | null;
  email: string;
  empresa_id: number;
  escola: string | null;
};

/** Estado lido pelo mock das consultas: quem é professor/admin e as linhas de preferência. */
const mockEstado: {
  professores: Pessoa[];
  admins: Pessoa[];
  linhas: Array<Record<string, unknown>>;
  turmas: Map<number, Array<{ id: number; nome: string }>>;
} = { professores: [], admins: [], linhas: [], turmas: new Map() };

function mockPendentes(tipo: string, periodo: string) {
  const pessoas =
    tipo === 'semanal_professor' ? mockEstado.professores : mockEstado.admins;
  return pessoas.filter((p) => {
    const linha = mockEstado.linhas.find(
      (l) => l.usuario_id === p.id && l.tipo === tipo,
    );
    return (
      !linha ||
      (linha.ativo &&
        (linha.ultimo_periodo === null ||
          (linha.ultimo_periodo as string) < periodo))
    );
  });
}

jest.mock('./relatorios-email-dados', () => ({
  destinatariosPendentes: jest.fn(
    (
      _f: unknown,
      tipo: string,
      periodo: string,
      _a: Date,
      aposId: number,
      lote: number,
    ) =>
      Promise.resolve(
        mockPendentes(tipo, periodo)
          .filter((p) => p.id > aposId)
          .slice(0, lote),
      ),
  ),
  contarPendentes: jest.fn((_f: unknown, tipo: string, periodo: string) =>
    Promise.resolve(mockPendentes(tipo, periodo).length),
  ),
  turmasDoProfessor: jest.fn((_f: unknown, id: number) =>
    Promise.resolve(mockEstado.turmas.get(id) ?? []),
  ),
  resumoSemanalDaTurma: jest.fn(
    (_m: unknown, turma: { id: number; nome: string }) =>
      Promise.resolve({
        ...turma,
        cadastrados: 20,
        ativos: 12,
        aulas: 30,
        partidas: 40,
        certificados: 1,
        tarefasVencidas: {
          tarefas: 1,
          noPrazo: 15,
          atrasadas: 2,
          pendentes: 3,
        },
        tarefasDaSemana: 2,
        desafio: null,
        semAtividade: ['Ana'],
        semAtividadeTotal: 1,
      }),
  ),
}));

// Segunda 07/12/2026 10:00 em Brasília (semana de 30/11) e terça seguinte.
const SEGUNDA = new Date('2026-12-07T13:00:00Z');
const TERCA = new Date('2026-12-08T13:00:00Z');
// Dia 1º/12/2026 09:00 em Brasília (mês de novembro).
const DIA_1 = new Date('2026-12-01T12:00:00Z');

const pessoa = (id: number): Pessoa => ({
  id,
  name: `Pessoa${id} Sobrenome`,
  nickname: null,
  email: `pessoa${id}@escola.test`,
  empresa_id: 3,
  escola: 'Escola',
});

function montar() {
  const { tabelas, dataSource } = bancoDosRelatorios(mockEstado.linhas);
  const email = emailFalso();
  const travas = new Map<string, string>();
  const contadores = new Map<string, number>();
  const redis = {
    acquireLease: jest.fn((chave: string, dono: string) => {
      if (travas.has(chave)) return Promise.resolve(false);
      travas.set(chave, dono);
      return Promise.resolve(true);
    }),
    releaseLease: jest.fn((chave: string) => {
      travas.delete(chave);
      return Promise.resolve();
    }),
    incrBy: jest.fn((chave: string, n: number) => {
      contadores.set(chave, (contadores.get(chave) ?? 0) + n);
      return Promise.resolve(contadores.get(chave)!);
    }),
  };
  const instituicao = {
    relatorioDoMes: jest.fn((empresaId: number, mes: string) =>
      Promise.resolve({
        empresa: { id: empresaId, nome: 'Escola' },
        meses: 1,
        inicio: `${mes}-01`,
        fim: `${mes}-30`,
        resumo: {
          alunosCadastrados: 10,
          alunosAtivos: 5,
          engajamento: 50,
          aulas: 1,
          modulos: 0,
          certificados: 0,
          partidas: 2,
          xp: 0,
          xpMedio: 0,
          acertoQuiz: null,
          quizzes: 0,
          tarefas: { noPrazo: 0, atrasadas: 0, pendentes: 0 },
          desafios: { batidos: 0, naoBatidos: 0 },
        },
        porMes: [],
        turmas: [],
        alunosSemTurma: 0,
        geradoEm: '',
      }),
    ),
  };
  const preferencias = new RelatoriosEmailPreferenciasService(
    dataSource as never,
    email as never,
  );
  const agendador = { registrar: jest.fn() };
  const servico = new RelatoriosEmailService(
    dataSource as never,
    email as never,
    preferencias,
    instituicao as never,
    redis as never,
    agendador as never,
  );
  return { servico, email, redis, tabelas, instituicao, agendador, travas };
}

describe('relatórios agendados por e-mail (job)', () => {
  let logs: string[];
  beforeEach(() => {
    mockEstado.linhas = [];
    mockEstado.professores = [pessoa(5), pessoa(6)];
    mockEstado.admins = [pessoa(2)];
    mockEstado.turmas = new Map([
      [5, [{ id: 40, nome: '5º A' }]],
      [6, [{ id: 41, nome: '5º B' }]],
    ]);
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
    const { servico, agendador } = montar();
    servico.onModuleInit();
    expect(agendador.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ nome: 'relatorios-email' }),
    );
  });

  it('antes de segunda 08:00 não manda o semanal', async () => {
    mockEstado.admins = [];
    const { servico, email } = montar();
    const [semanal] = await servico.rodada(new Date('2026-12-07T10:30:00Z'));
    expect(semanal.periodo).toBeNull();
    expect(email.sendComposed).not.toHaveBeenCalled();
  });

  it('um semanal por professor e semana; a segunda rodada não repete', async () => {
    mockEstado.admins = [];
    const { servico, email } = montar();
    const [semanal, mensal] = await servico.rodada(SEGUNDA);
    expect(semanal).toMatchObject({
      periodo: '2026-11-30',
      enviados: 2,
      falhas: 0,
    });
    expect(mensal).toMatchObject({ periodo: '2026-11', enviados: 0 });
    expect(email.sendComposed).toHaveBeenCalledTimes(2);
    const [para, mensagem, chave, cabecalhos, categoria] = email.sendComposed
      .mock.calls[0] as [
      string,
      ComposedEmail,
      string,
      Record<string, string>,
      string,
    ];
    expect(para).toBe('pessoa5@escola.test');
    expect(mensagem.subject).toContain('5º A');
    expect(chave).toBe('relatorio-semanal_professor-5-2026-11-30');
    expect(categoria).toBe('resumo');
    expect(cabecalhos['List-Unsubscribe']).toMatch(
      /^<https:\/\/secureplaybr\.com\/relatorios\/descadastrar#[A-Za-z0-9_-]{43}>$/,
    );
    expect(mensagem.text).toContain('Olá, Pessoa5!');
    expect(mensagem.text).not.toContain('Sobrenome');
    expect(mockEstado.linhas).toHaveLength(2);
    expect(mockEstado.linhas[0]).toMatchObject({
      ultimo_periodo: '2026-11-30',
      ativo: true,
    });

    await servico.rodada(TERCA);
    expect(email.sendComposed).toHaveBeenCalledTimes(2);
    expect(logs.join('\n')).not.toMatch(/@|Sobrenome/);
  });

  it('o mensal vai para a direção no dia 1 com o mês anterior do R5', async () => {
    mockEstado.professores = [];
    const { servico, email, instituicao } = montar();
    const [, mensal] = await servico.rodada(DIA_1);
    expect(mensal).toMatchObject({ periodo: '2026-11', enviados: 1 });
    expect(instituicao.relatorioDoMes).toHaveBeenCalledWith(3, '2026-11');
    const [, mensagem, chave] = email.sendComposed.mock.calls[0] as [
      string,
      ComposedEmail,
      string,
    ];
    expect(chave).toBe('relatorio-mensal_escola-2-2026-11');
    expect(mensagem.content.action.url).toBe(
      'https://secureplaybr.com/admin/relatorios/escola',
    );
  });

  it('quem desligou não recebe (opt-out da própria pessoa)', async () => {
    mockEstado.linhas.push({
      usuario_id: 5,
      tipo: 'semanal_professor',
      ativo: false,
      descadastro_chave: 'x'.repeat(43),
      descadastro_token_hash: 'h'.repeat(64),
      ultimo_periodo: null,
      ultimo_envio_em: null,
    });
    const { servico, email } = montar();
    await servico.enviarPeriodo('semanal_professor', '2026-11-30', SEGUNDA);
    expect(email.sendComposed).toHaveBeenCalledTimes(1);
    expect((email.sendComposed.mock.calls[0] as string[])[0]).toBe(
      'pessoa6@escola.test',
    );
  });

  it('sem orçamento global: não marca ninguém e conta os adiados', async () => {
    const { servico, email } = montar();
    email.orcamentoDisponivel.mockResolvedValue(false);
    const balanco = await servico.enviarPeriodo(
      'semanal_professor',
      '2026-11-30',
      SEGUNDA,
    );
    expect(balanco).toMatchObject({ enviados: 0, adiados: 2 });
    expect(email.sendComposed).not.toHaveBeenCalled();
    expect(mockEstado.linhas).toHaveLength(0);
    expect(logs.join('\n')).toContain('2 adiados pelo orçamento diário');
  });

  it('orçamento acabou no meio: desfaz a marca e o resto sai nos dias seguintes', async () => {
    const { servico, email } = montar();
    email.sendComposed.mockRejectedValueOnce(
      new OrcamentoEmailEsgotado('resumo'),
    );
    const primeira = await servico.enviarPeriodo(
      'semanal_professor',
      '2026-11-30',
      SEGUNDA,
    );
    expect(primeira).toMatchObject({ enviados: 0, falhas: 0, adiados: 2 });
    expect(mockEstado.linhas[0].ultimo_periodo).toBeNull();
    const seguinte = await servico.enviarPeriodo(
      'semanal_professor',
      '2026-11-30',
      TERCA,
    );
    expect(seguinte).toMatchObject({ enviados: 2 });
  });

  it('falha no envio desfaz a marca; depois de 3 falhas fica para o próximo ciclo', async () => {
    mockEstado.professores = [pessoa(5)];
    const { servico, email } = montar();
    email.sendComposed.mockRejectedValue(new Error('Resend 500'));
    for (let i = 1; i < MAX_TENTATIVAS; i++) {
      const b = await servico.enviarPeriodo(
        'semanal_professor',
        '2026-11-30',
        SEGUNDA,
      );
      expect(b.falhas).toBe(1);
      expect(mockEstado.linhas[0].ultimo_periodo).toBeNull();
    }
    await servico.enviarPeriodo('semanal_professor', '2026-11-30', SEGUNDA);
    expect(mockEstado.linhas[0].ultimo_periodo).toBe('2026-11-30');
    await servico.enviarPeriodo('semanal_professor', '2026-11-30', SEGUNDA);
    expect(email.sendComposed).toHaveBeenCalledTimes(MAX_TENTATIVAS);
    expect(logs.join('\n')).not.toContain('escola.test');
  });

  it('professor sem turma ativa na hora do envio: marca a semana sem e-mail', async () => {
    mockEstado.turmas = new Map();
    const { servico, email } = montar();
    const b = await servico.enviarPeriodo(
      'semanal_professor',
      '2026-11-30',
      SEGUNDA,
    );
    expect(b).toMatchObject({ enviados: 0, ignorados: 2 });
    expect(email.sendComposed).not.toHaveBeenCalled();
  });

  it('trava própria no Redis: rodada concorrente não envia, e sem Redis nada sai', async () => {
    const { servico, email, travas, redis } = montar();
    travas.set('lock:relatorios-email', 'outra-instancia');
    expect(await servico.rodada(SEGUNDA)).toEqual([]);
    travas.clear();
    redis.acquireLease.mockRejectedValueOnce(new Error('offline'));
    expect(await servico.rodada(SEGUNDA)).toEqual([]);
    expect(email.sendComposed).not.toHaveBeenCalled();
    await servico.rodada(SEGUNDA);
    expect(travas.size).toBe(0);
  });

  it('chave do servidor mudou: o hash da linha acompanha antes do envio', async () => {
    mockEstado.professores = [pessoa(5)];
    const { servico } = montar();
    await servico.enviarPeriodo('semanal_professor', '2026-11-30', SEGUNDA);
    process.env.JWT_SECRET = 'outra-chave';
    const linha = mockEstado.linhas[0];
    await servico.enviarPeriodo('semanal_professor', '2026-12-07', TERCA);
    expect(linha.descadastro_token_hash).toBe(
      hashToken(tokenDescadastro(String(linha.descadastro_chave))),
    );
  });
});
