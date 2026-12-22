import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { HttpServer } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { reportException } from '../../observability/sentry';
import { descreverErro } from '../utils/erro-log';
import { urlParaLog } from '../security/request-log';
import { normalizarRota } from '../../saude/metricas-rota';

export const MENSAGEM_ERRO_INTERNO = 'Erro interno do servidor';

type RequisicaoHttp = {
  id?: unknown;
  method?: string;
  url?: string;
  routeOptions?: { url?: string };
  user?: { userId?: unknown } | null;
};

function idDoUsuario(request: RequisicaoHttp | undefined): string | undefined {
  const id = request?.user?.userId;
  return typeof id === 'number' || typeof id === 'string'
    ? String(id)
    : undefined;
}

/**
 * Filtro global: HttpException 4xx segue o comportamento padrão do Nest. Erros 5xx
 * (HttpException 5xx ou qualquer outro erro, que vira 500 genérico) são logados só com
 * nome, código e rota, sem query, parâmetros, mensagem do driver ou stack (que podem
 * ter dados pessoais), vão para o Sentry quando ele está ligado e a resposta leva o
 * `requestId`, o mesmo do cabeçalho x-request-id e do log.
 */
/** 5xx sanitizado para o painel de saúde: rota normalizada, nome do erro, sem mensagem. */
export type RegistroDeErro5xx = (erro: {
  rota: string;
  status: number;
  erro: string;
  requestId?: string;
}) => void;

@Catch()
export class SafeExceptionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger('ExceptionsHandler');

  constructor(
    applicationRef?: HttpServer,
    private readonly aoErro5xx?: RegistroDeErro5xx,
  ) {
    super(applicationRef);
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    if (host.getType() !== 'http' || status < 500) {
      super.catch(exception, host);
      return;
    }

    const http = host.switchToHttp();
    const request = http.getRequest<RequisicaoHttp | undefined>();
    const requestId = typeof request?.id === 'string' ? request.id : undefined;

    this.logger.error(
      `${resumoDoErro(exception)} ${status} em ${rota(request)}`,
    );
    reportException(exception, {
      requestId,
      userId: idDoUsuario(request),
    });
    this.registrarNoPainel(exception, status, request, requestId);

    const corpo = corpoDoErro(exception);
    this.applicationRef?.reply(
      http.getResponse(),
      requestId ? { ...corpo, requestId } : corpo,
      status,
    );
  }

  private registrarNoPainel(
    exception: unknown,
    status: number,
    request: RequisicaoHttp | undefined,
    requestId: string | undefined,
  ): void {
    if (!this.aoErro5xx) return;
    try {
      this.aoErro5xx({
        rota: normalizarRota(request?.method, request?.routeOptions?.url),
        status,
        erro: resumoDoErro(exception),
        requestId,
      });
    } catch {
      // O painel de saúde nunca muda a resposta do erro.
    }
  }
}

function resumoDoErro(exception: unknown): string {
  const { nome, codigo } = descreverErro(exception);
  return codigo ? `${nome} (${codigo})` : nome;
}

function rota(request: RequisicaoHttp | undefined): string {
  const caminho = urlParaLog(request?.url ?? '') || '-';
  return `${request?.method ?? '-'} ${caminho}`;
}

/** 500 genérico para erros inesperados; HttpException 5xx mantém o próprio corpo. */
function corpoDoErro(exception: unknown): object {
  if (!(exception instanceof HttpException)) {
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: MENSAGEM_ERRO_INTERNO,
    };
  }
  const resposta = exception.getResponse();
  return typeof resposta === 'object' && resposta !== null
    ? resposta
    : { statusCode: exception.getStatus(), message: resposta };
}
