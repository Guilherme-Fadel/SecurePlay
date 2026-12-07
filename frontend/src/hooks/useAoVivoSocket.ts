import { useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { SOCKET_ORIGIN, SOCKET_PATH } from '@/services/api-config';
import { SESSION_RENEWED_EVENT } from '@/services/session-events';

/**
 * Conexão própria das telas do modo ao vivo (mesmo cookie de sessão do HTTP).
 * `conectado` muda a cada queda/volta; a tela usa para entrar de novo na sala.
 */
export function useAoVivoSocket(ativo: boolean): { socket: Socket | null; conectado: boolean } {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [conectado, setConectado] = useState(false);

  useEffect(() => {
    if (!ativo) return;
    const novo = io(SOCKET_ORIGIN, {
      path: SOCKET_PATH,
      withCredentials: true,
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 8000,
    });
    const ligar = () => setConectado(true);
    const desligar = () => setConectado(false);
    novo.on('connect', ligar);
    novo.on('disconnect', desligar);
    const renovar = () => {
      novo.disconnect();
      novo.connect();
    };
    window.addEventListener(SESSION_RENEWED_EVENT, renovar);
    setSocket(novo);
    return () => {
      window.removeEventListener(SESSION_RENEWED_EVENT, renovar);
      novo.off('connect', ligar);
      novo.off('disconnect', desligar);
      novo.disconnect();
      setSocket(null);
      setConectado(false);
    };
  }, [ativo]);

  return { socket, conectado };
}
