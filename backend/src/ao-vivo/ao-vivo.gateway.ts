import { Logger, OnModuleInit } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { GATEWAY_OPTIONS } from '../gateway/gateway-options';
import { AoVivoService, type ComandoProfessor } from './ao-vivo.service';
import { AoVivoAlunoService } from './ao-vivo-aluno.service';
import { AoVivoErro } from './ao-vivo-erros';
import { AoVivoMotor } from './ao-vivo-motor';
import { MAX_PERGUNTAS } from './ao-vivo-regras';
import type { VisaoAluno, VisaoProfessor } from './ao-vivo.visoes';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ERRO_GENERICO = 'Não foi possível concluir agora. Tente de novo.';
const COMANDOS: ComandoProfessor[] = [
  'iniciar',
  'fechar',
  'placar',
  'proxima',
  'encerrar',
];

type Resposta<T> = { ok: true; visao: T } | { ok: false; erro: string };

interface VinculoAoVivo {
  salaId: string;
  papel: 'professor' | 'aluno';
}

export const salaDoProfessor = (salaId: string) => `aovivo:${salaId}:professor`;
export const salaDoAluno = (salaId: string, usuarioId: number) =>
  `aovivo:${salaId}:aluno:${usuarioId}`;

/** Corpo do evento: só objeto simples, com os campos esperados e tipos conferidos. */
function corpo(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    throw new AoVivoErro('Pedido inválido');
  return payload as Record<string, unknown>;
}

function salaIdDe(payload: Record<string, unknown>): string {
  const salaId = payload.salaId;
  if (typeof salaId !== 'string' || !UUID.test(salaId))
    throw new AoVivoErro('Pedido inválido');
  return salaId;
}

function inteiro(valor: unknown, maximo: number): number {
  if (
    !Number.isSafeInteger(valor) ||
    (valor as number) < 0 ||
    (valor as number) > maximo
  )
    throw new AoVivoErro('Pedido inválido');
  return valor as number;
}

/**
 * Eventos do modo ao vivo no mesmo servidor Socket.IO do AppGateway. A autenticação
 * (cookie da sessão, revalidada a cada pacote) é a do AppGateway: aqui só se lê o
 * `userId` que ele gravou em `client.data`. O cliente só informa a sala, o código e o
 * índice da alternativa; papel, escopo, tempo e pontos são decididos no servidor.
 * Estado no Redis, mas o adapter é o padrão (em memória): vale para 1 instância.
 */
@WebSocketGateway(GATEWAY_OPTIONS)
export class AoVivoGateway implements OnGatewayDisconnect, OnModuleInit {
  @WebSocketServer() server: Server;
  private readonly logger = new Logger('AoVivoGateway');

  constructor(
    private readonly aoVivo: AoVivoService,
    private readonly alunos: AoVivoAlunoService,
    private readonly motor: AoVivoMotor,
  ) {}

  onModuleInit() {
    this.motor.definirEmissor({
      professor: (salaId, visao) =>
        this.server
          ?.to(salaDoProfessor(salaId))
          .emit('ao-vivo:professor', visao),
      aluno: (salaId, usuarioId, visao) =>
        this.server
          ?.to(salaDoAluno(salaId, usuarioId))
          .emit('ao-vivo:aluno', visao),
      removido: (salaId, usuarioId) => {
        const sala = salaDoAluno(salaId, usuarioId);
        this.server?.to(sala).emit('ao-vivo:removido', { salaId });
        this.server?.in(sala).socketsLeave(sala);
      },
    });
  }

  @SubscribeMessage('ao-vivo:apresentar')
  apresentar(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ): Promise<Resposta<VisaoProfessor>> {
    return this.tratar(client, async (userId) => {
      const salaId = salaIdDe(corpo(payload));
      const visao = await this.aoVivo.apresentar(userId, salaId);
      await this.vincular(client, { salaId, papel: 'professor' }, [
        salaDoProfessor(salaId),
      ]);
      return visao;
    });
  }

  @SubscribeMessage('ao-vivo:comando')
  comando(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ): Promise<Resposta<VisaoProfessor>> {
    return this.tratar(client, async (userId) => {
      const dados = corpo(payload);
      const salaId = salaIdDe(dados);
      const comando = dados.comando as ComandoProfessor;
      if (!COMANDOS.includes(comando)) throw new AoVivoErro('Pedido inválido');
      this.exigirVinculo(client, salaId, 'professor');
      return this.aoVivo.comandar(userId, salaId, comando);
    });
  }

  @SubscribeMessage('ao-vivo:remover')
  remover(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ): Promise<Resposta<VisaoProfessor>> {
    return this.tratar(client, async (userId) => {
      const dados = corpo(payload);
      const salaId = salaIdDe(dados);
      const alvo = dados.participante;
      if (!Number.isSafeInteger(alvo) || (alvo as number) <= 0)
        throw new AoVivoErro('Pedido inválido');
      this.exigirVinculo(client, salaId, 'professor');
      return this.aoVivo.remover(userId, salaId, alvo as number);
    });
  }

  @SubscribeMessage('ao-vivo:entrar')
  entrar(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ): Promise<Resposta<VisaoAluno>> {
    return this.tratar(client, async (userId) => {
      const { salaId, visao } = await this.alunos.entrar(
        userId,
        corpo(payload).codigo,
      );
      await this.vincular(client, { salaId, papel: 'aluno' }, [
        salaDoAluno(salaId, userId),
      ]);
      return visao;
    });
  }

  @SubscribeMessage('ao-vivo:responder')
  responder(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ): Promise<Resposta<VisaoAluno>> {
    return this.tratar(client, async (userId) => {
      const dados = corpo(payload);
      const vinculo = this.vinculoDe(client);
      if (vinculo?.papel !== 'aluno')
        throw new AoVivoErro('Entre na sala primeiro');
      const indice = inteiro(dados.pergunta, MAX_PERGUNTAS - 1);
      const alternativa = inteiro(dados.alternativa, 5);
      return this.alunos.responder(userId, vinculo.salaId, indice, alternativa);
    });
  }

  @SubscribeMessage('ao-vivo:sair')
  sair(@ConnectedSocket() client: Socket): { ok: true } {
    const vinculo = this.vinculoDe(client);
    if (vinculo) void this.desvincular(client, vinculo);
    return { ok: true };
  }

  async handleDisconnect(client: Socket) {
    const vinculo = this.vinculoDe(client);
    if (vinculo?.papel === 'professor')
      await this.professorSaiu(vinculo.salaId);
  }

  private async professorSaiu(salaId: string) {
    try {
      const restantes = await this.server
        .in(salaDoProfessor(salaId))
        .fetchSockets();
      if (!restantes.length) await this.aoVivo.pausar(salaId);
    } catch (error) {
      this.logger.warn(`Falha ao pausar a sala ${salaId}: ${String(error)}`);
    }
  }

  private usuarioDe(client: Socket): number {
    const userId = (client.data as { userId?: unknown } | undefined)?.userId;
    if (!Number.isSafeInteger(userId) || (userId as number) <= 0)
      throw new AoVivoErro('Sessão inválida');
    return userId as number;
  }

  private vinculoDe(client: Socket): VinculoAoVivo | undefined {
    return (client.data as { aoVivo?: VinculoAoVivo } | undefined)?.aoVivo;
  }

  private exigirVinculo(
    client: Socket,
    salaId: string,
    papel: VinculoAoVivo['papel'],
  ) {
    const vinculo = this.vinculoDe(client);
    if (vinculo?.salaId !== salaId || vinculo.papel !== papel)
      throw new AoVivoErro('Abra a sala primeiro');
  }

  private async vincular(
    client: Socket,
    vinculo: VinculoAoVivo,
    salas: string[],
  ) {
    const anterior = this.vinculoDe(client);
    if (
      anterior &&
      (anterior.salaId !== vinculo.salaId || anterior.papel !== vinculo.papel)
    )
      await this.desvincular(client, anterior);
    (client.data as { aoVivo?: VinculoAoVivo }).aoVivo = vinculo;
    await client.join(salas);
  }

  private async desvincular(client: Socket, vinculo: VinculoAoVivo) {
    const userId = (client.data as { userId?: number }).userId ?? 0;
    delete (client.data as { aoVivo?: VinculoAoVivo }).aoVivo;
    await client.leave(
      vinculo.papel === 'professor'
        ? salaDoProfessor(vinculo.salaId)
        : salaDoAluno(vinculo.salaId, userId),
    );
    if (vinculo.papel === 'professor') await this.professorSaiu(vinculo.salaId);
  }

  private async tratar<T>(
    client: Socket,
    trabalho: (userId: number) => Promise<T>,
  ): Promise<Resposta<T>> {
    try {
      return { ok: true, visao: await trabalho(this.usuarioDe(client)) };
    } catch (error) {
      if (error instanceof AoVivoErro)
        return { ok: false, erro: error.message };
      this.logger.warn(
        `Falha no modo ao vivo (socket ${client.id}): ${String(error)}`,
      );
      return { ok: false, erro: ERRO_GENERICO };
    }
  }
}
