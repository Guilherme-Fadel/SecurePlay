import { AoVivoGateway, salaDoAluno, salaDoProfessor } from './ao-vivo.gateway';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { AppGateway } from '../gateway/app.gateway';
import { SocketIoAdapter } from '../gateway/socket-io.adapter';
import { SocketSessionService } from '../auth/socket-session.service';
import { AoVivoService } from './ao-vivo.service';
import { AoVivoAlunoService } from './ao-vivo-aluno.service';
import { AoVivoErro } from './ao-vivo-erros';
import { AoVivoMotor, type EmissorAoVivo } from './ao-vivo-motor';

const SALA = '0b6f0b5e-3c1d-4d7e-9a43-6f1e2c3b4a5d';

function montar() {
  const service = {
    apresentar: jest.fn().mockResolvedValue({ sala: { id: SALA } }),
    comandar: jest.fn().mockResolvedValue({ sala: { id: SALA } }),
    remover: jest.fn().mockResolvedValue({ sala: { id: SALA } }),
    entrar: jest
      .fn()
      .mockResolvedValue({ salaId: SALA, visao: { fase: 'lobby' } }),
    responder: jest.fn().mockResolvedValue({ fase: 'pergunta' }),
    pausar: jest.fn().mockResolvedValue(undefined),
  };
  const emitidos: Array<{ sala: string; evento: string; dados: unknown }> = [];
  const restantes: unknown[] = [];
  const server = {
    to: jest.fn((sala: string) => ({
      emit: (evento: string, dados: unknown) =>
        emitidos.push({ sala, evento, dados }),
    })),
    in: jest.fn(() => ({
      fetchSockets: jest.fn().mockResolvedValue(restantes),
      socketsLeave: jest.fn(),
    })),
  };
  const motor = { definirEmissor: jest.fn() };
  const gateway = new AoVivoGateway(
    service as never,
    service as never,
    motor as never,
  );
  gateway.server = server as never;
  gateway.onModuleInit();
  const socket = (userId?: unknown) => ({
    id: 'fixture-socket',
    data: userId === undefined ? {} : { userId },
    join: jest.fn().mockResolvedValue(undefined),
    leave: jest.fn().mockResolvedValue(undefined),
  });
  return { gateway, service, motor, server, emitidos, restantes, socket };
}

describe('AoVivoGateway — eventos validados', () => {
  it('socket sem sessão autenticada (sem userId do AppGateway) não chega ao serviço', async () => {
    const { gateway, service, socket } = montar();
    const resposta = await gateway.entrar(socket() as never, {
      codigo: '123456',
    });
    expect(resposta).toEqual({ ok: false, erro: 'Sessão inválida' });
    expect(service.entrar).not.toHaveBeenCalled();
  });

  it('aluno entra pelo código: usuário vem da sessão, nunca do corpo', async () => {
    const { gateway, service, socket } = montar();
    const client = socket(27);
    const resposta = await gateway.entrar(client as never, {
      codigo: '123456',
      userId: 1,
      turmaId: 99,
    });
    expect(resposta).toEqual({ ok: true, visao: { fase: 'lobby' } });
    expect(service.entrar).toHaveBeenCalledWith(27, '123456');
    expect(client.join).toHaveBeenCalledWith([salaDoAluno(SALA, 27)]);
    expect(client.data).toMatchObject({
      aoVivo: { salaId: SALA, papel: 'aluno' },
    });
  });

  it.each([null, 'texto', [1, 2], 42])(
    'payload que não é objeto é recusado: %p',
    async (payload) => {
      const { gateway, service, socket } = montar();
      expect(await gateway.entrar(socket(27) as never, payload)).toEqual({
        ok: false,
        erro: 'Pedido inválido',
      });
      expect(service.entrar).not.toHaveBeenCalled();
    },
  );

  it('responder: só depois de entrar, com índices inteiros no intervalo; a sala vem do vínculo', async () => {
    const { gateway, service, socket } = montar();
    const client = socket(27);
    expect(
      await gateway.responder(client as never, { pergunta: 0, alternativa: 1 }),
    ).toEqual({ ok: false, erro: 'Entre na sala primeiro' });
    await gateway.entrar(client as never, { codigo: '123456' });
    for (const ruim of [
      { pergunta: 0, alternativa: 1.5 },
      { pergunta: -1, alternativa: 1 },
      { pergunta: 0, alternativa: 6 },
      { pergunta: 15, alternativa: 0 },
      { pergunta: '0', alternativa: 1 },
      { pergunta: 0 },
    ])
      expect(await gateway.responder(client as never, ruim)).toEqual({
        ok: false,
        erro: 'Pedido inválido',
      });
    expect(service.responder).not.toHaveBeenCalled();
    await gateway.responder(client as never, {
      pergunta: 2,
      alternativa: 3,
      salaId: 'outra',
      pontos: 1000,
    });
    expect(service.responder).toHaveBeenCalledWith(27, SALA, 2, 3);
  });

  it('professor: salaId precisa ser UUID; comandos só da lista e só na sala apresentada', async () => {
    const { gateway, service, socket } = montar();
    const client = socket(50);
    expect(
      await gateway.apresentar(client as never, { salaId: '../x' }),
    ).toEqual({
      ok: false,
      erro: 'Pedido inválido',
    });
    expect(
      await gateway.comando(client as never, {
        salaId: SALA,
        comando: 'iniciar',
      }),
    ).toEqual({ ok: false, erro: 'Abra a sala primeiro' });
    await gateway.apresentar(client as never, { salaId: SALA });
    expect(service.apresentar).toHaveBeenCalledWith(50, SALA);
    expect(client.join).toHaveBeenCalledWith([salaDoProfessor(SALA)]);
    expect(
      await gateway.comando(client as never, {
        salaId: SALA,
        comando: 'apagar-tudo',
      }),
    ).toEqual({ ok: false, erro: 'Pedido inválido' });
    await gateway.comando(client as never, {
      salaId: SALA,
      comando: 'proxima',
    });
    expect(service.comandar).toHaveBeenCalledWith(50, SALA, 'proxima');
    expect(
      await gateway.remover(client as never, {
        salaId: SALA,
        participante: 'x',
      }),
    ).toEqual({ ok: false, erro: 'Pedido inválido' });
    await gateway.remover(client as never, { salaId: SALA, participante: 27 });
    expect(service.remover).toHaveBeenCalledWith(50, SALA, 27);
  });

  it('aluno não usa comandos do professor', async () => {
    const { gateway, service, socket } = montar();
    const client = socket(27);
    await gateway.entrar(client as never, { codigo: '123456' });
    expect(
      await gateway.comando(client as never, {
        salaId: SALA,
        comando: 'encerrar',
      }),
    ).toEqual({ ok: false, erro: 'Abra a sala primeiro' });
    expect(service.comandar).not.toHaveBeenCalled();
  });

  it('erro de regra volta com a mensagem; erro inesperado volta genérico', async () => {
    const { gateway, service, socket } = montar();
    service.entrar.mockRejectedValueOnce(
      new AoVivoErro('A sala já está cheia.'),
    );
    expect(
      await gateway.entrar(socket(27) as never, { codigo: '123456' }),
    ).toEqual({
      ok: false,
      erro: 'A sala já está cheia.',
    });
    service.entrar.mockRejectedValueOnce(new Error('ECONNRESET redis interno'));
    const resposta = await gateway.entrar(socket(27) as never, {
      codigo: '123456',
    });
    expect(resposta.ok).toBe(false);
    expect(JSON.stringify(resposta)).not.toContain('redis');
  });

  it('último professor desconectado pausa a sala; com outra tela aberta, não', async () => {
    const { gateway, service, socket, restantes } = montar();
    const client = socket(50);
    await gateway.apresentar(client as never, { salaId: SALA });
    restantes.push({ id: 'outra-tela' });
    await gateway.handleDisconnect(client as never);
    expect(service.pausar).not.toHaveBeenCalled();
    restantes.length = 0;
    await gateway.handleDisconnect(client as never);
    expect(service.pausar).toHaveBeenCalledWith(SALA);
    const aluno = socket(27);
    await gateway.entrar(aluno as never, { codigo: '123456' });
    service.pausar.mockClear();
    await gateway.handleDisconnect(aluno as never);
    expect(service.pausar).not.toHaveBeenCalled();
  });

  it('emissor manda a tela de cada um só para a sala dele no Socket.IO', () => {
    const { motor, emitidos } = montar();
    const [[emissor]] = motor.definirEmissor.mock.calls as unknown as [
      [EmissorAoVivo],
    ];
    emissor.professor(SALA, { sala: 1 } as never);
    emissor.aluno(SALA, 27, { eu: 1 } as never);
    emissor.removido(SALA, 31);
    expect(emitidos).toEqual([
      {
        sala: salaDoProfessor(SALA),
        evento: 'ao-vivo:professor',
        dados: { sala: 1 },
      },
      {
        sala: salaDoAluno(SALA, 27),
        evento: 'ao-vivo:aluno',
        dados: { eu: 1 },
      },
      {
        sala: salaDoAluno(SALA, 31),
        evento: 'ao-vivo:removido',
        dados: { salaId: SALA },
      },
    ]);
  });
});

describe('AoVivoGateway — mesmo servidor do AppGateway', () => {
  it('sobe junto com o AppGateway no mesmo Socket.IO (mesmo allowRequest)', async () => {
    const modulo = await Test.createTestingModule({
      providers: [
        AoVivoGateway,
        AppGateway,
        { provide: SocketSessionService, useValue: {} },
        { provide: AoVivoService, useValue: {} },
        { provide: AoVivoAlunoService, useValue: {} },
        { provide: AoVivoMotor, useValue: { definirEmissor: jest.fn() } },
      ],
    }).compile();
    const app = modulo.createNestApplication(new FastifyAdapter());
    app.useWebSocketAdapter(new SocketIoAdapter(app));
    await app.listen(0, '127.0.0.1');
    try {
      const aoVivo = app.get(AoVivoGateway);
      const principal = app.get(AppGateway);
      expect(aoVivo.server).toBeDefined();
      expect(aoVivo.server).toBe(principal.server);
    } finally {
      await app.close();
    }
  });
});
