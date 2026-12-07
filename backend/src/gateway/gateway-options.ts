import type { IncomingMessage } from 'http';
import type { GatewayMetadata } from '@nestjs/websockets';
import {
  getAllowedOrigins,
  isAllowedOrigin,
  isDevEnvironment,
  isLocalOrigin,
} from '../config/origins';

/**
 * Opções do servidor Socket.IO, compartilhadas por todos os gateways do namespace
 * padrão (o Nest exige o mesmo `allowRequest` em quem divide o servidor).
 */
export const GATEWAY_OPTIONS: GatewayMetadata = {
  cors: { origin: getAllowedOrigins(), credentials: true },
  allowRequest: (
    request: IncomingMessage,
    done: (error: string | null, allowed: boolean) => void,
  ) => {
    const origin = request.headers.origin;
    done(
      null,
      isAllowedOrigin(origin) || (isDevEnvironment() && isLocalOrigin(origin)),
    );
  },
  transports: ['websocket', 'polling'],
};
