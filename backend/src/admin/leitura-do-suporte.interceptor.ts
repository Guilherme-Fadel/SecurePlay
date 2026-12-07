import {
  CallHandler,
  ExecutionContext,
  Inject,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { ROLES_KEY } from '../auth/roles.decorator';
import { Role } from '../auth/roles.enum';
import { SEM_DADOS_DE_ALUNOS, metodoDeLeitura } from '../auth/permissoes';
import { Turma } from '../turma/entities/turma.entity';
import { Usuario } from '../usuario/usuario.entity';
import { AdminAuditService } from './admin-audit.service';

/** Mesma leitura (pessoa, rota, alvo) entra uma vez a cada 10 minutos. */
const JANELA_MS = 10 * 60 * 1000;
const LIMITE_DE_CHAVES = 5000;

type Pedido = {
  method?: string;
  url?: string;
  routeOptions?: { url?: string };
  params?: Record<string, string | undefined>;
  query?: Record<string, unknown>;
  user?: { userId?: number; role?: Role };
};

function inteiro(valor: unknown): number | null {
  const n = Number(valor);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * A7: o suporte da plataforma lê dados de alunos; cada leitura dessas fica na
 * auditoria da escola (quem, qual rota, qual turma ou pessoa). Leitura sem
 * escola definida (listas globais) vai para o log da aplicação.
 */
@Injectable()
export class LeituraDoSuporteInterceptor implements NestInterceptor {
  private readonly logger = new Logger('LeituraDoSuporte');
  private readonly recentes = new Map<string, number>();

  constructor(
    private readonly reflector: Reflector,
    @Inject('DATA_SOURCE') private readonly dataSource: DataSource,
    private readonly auditoria: AdminAuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    if (context.getType() === 'http') {
      const pedido = context.switchToHttp().getRequest<Pedido>();
      if (this.deveRegistrar(context, pedido))
        void this.registrar(pedido).catch((erro: unknown) =>
          this.logger.error(
            `Falha ao registrar leitura do suporte: ${String(erro)}`,
          ),
        );
    }
    return next.handle();
  }

  private deveRegistrar(context: ExecutionContext, pedido: Pedido) {
    if (pedido.user?.role !== Role.SUPPORT || !pedido.user.userId) return false;
    if (!metodoDeLeitura(pedido.method)) return false;
    const alvos = [context.getHandler(), context.getClass()];
    // Só rotas da gestão (com `@Roles`); a própria conta não entra.
    const papeis = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES_KEY,
      alvos,
    );
    if (!papeis?.includes(Role.SUPPORT)) return false;
    return !this.reflector.getAllAndOverride<boolean>(
      SEM_DADOS_DE_ALUNOS,
      alvos,
    );
  }

  async registrar(pedido: Pedido) {
    const atorId = pedido.user!.userId!;
    const rota = pedido.routeOptions?.url ?? pedido.url?.split('?')[0] ?? '';
    const params = pedido.params ?? {};
    const turmaId = inteiro(params.turmaId);
    // `/usuarios/:id/...` (atividade da pessoa) também identifica a pessoa lida.
    const usuarioId =
      inteiro(params.usuarioId) ??
      inteiro(params.alunoId) ??
      (/\/usuarios\/:id(\/|$)/.test(rota) ? inteiro(params.id) : null);
    const alvo = turmaId
      ? { tipo: 'turma', id: turmaId }
      : usuarioId
        ? { tipo: 'usuario', id: usuarioId }
        : { tipo: 'empresa', id: null };
    let empresaId =
      inteiro(params.empresaId) ?? inteiro(pedido.query?.empresaId);
    if (!empresaId && turmaId)
      empresaId =
        (await this.dataSource
          .getRepository(Turma)
          .findOne({ where: { id: turmaId }, select: ['id', 'empresa_id'] }))
          ?.empresa_id ?? null;
    if (!empresaId && usuarioId)
      empresaId =
        (await this.dataSource
          .getRepository(Usuario)
          .findOne({ where: { id: usuarioId }, select: ['id', 'empresa_id'] }))
          ?.empresa_id ?? null;

    const chave = `${atorId}|${rota}|${empresaId ?? '-'}|${alvo.tipo}:${alvo.id ?? '-'}`;
    if (!this.primeiraNaJanela(chave)) return;

    if (!empresaId) {
      this.logger.log(
        JSON.stringify({ acao: 'suporte.leitura', atorId, rota }),
      );
      return;
    }
    await this.auditoria.registrar({
      empresaId,
      atorId,
      acao: 'suporte.leitura',
      alvoTipo: alvo.tipo,
      alvoId: alvo.id ?? empresaId,
      detalhes: { rota },
    });
  }

  private primeiraNaJanela(chave: string) {
    const agora = Date.now();
    const anterior = this.recentes.get(chave);
    if (anterior && agora - anterior < JANELA_MS) return false;
    if (this.recentes.size >= LIMITE_DE_CHAVES) this.recentes.clear();
    this.recentes.set(chave, agora);
    return true;
  }
}
