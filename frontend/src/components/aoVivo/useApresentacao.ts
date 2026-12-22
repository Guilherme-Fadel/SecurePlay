import { useCallback, useEffect, useRef, useState } from 'react';
import { useAoVivoSocket } from '@/hooks/useAoVivoSocket';
import { emitirAoVivo, type VisaoProfessor } from '@/services/aoVivo';

export type ComandoAoVivo = 'iniciar' | 'fechar' | 'placar' | 'proxima' | 'encerrar';

/**
 * Tela de apresentação do professor: abre a sala no socket (e retoma, se estava pausada),
 * recebe a visão a cada mudança e manda os comandos. Ao reconectar, abre de novo.
 */
export function useApresentacao(salaId: string | null) {
  const { socket, conectado } = useAoVivoSocket(salaId !== null);
  const [visao, setVisao] = useState<{ dado: VisaoProfessor; recebidoEm: number } | null>(null);
  const [erroFatal, setErroFatal] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const ocupadoRef = useRef(false);

  const receber = useCallback((dado: VisaoProfessor) => {
    if (dado?.sala?.id !== salaId) return;
    setVisao({ dado, recebidoEm: Date.now() });
  }, [salaId]);

  useEffect(() => {
    if (!socket || !conectado || !salaId) return;
    let ativo = true;
    void emitirAoVivo<VisaoProfessor>(socket, 'ao-vivo:apresentar', { salaId }).then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) {
        setErroFatal(null);
        setErro(null);
        receber(resposta.visao);
      } else if (resposta.erro.startsWith('A conexão')) setErro(resposta.erro);
      else setErroFatal(resposta.erro);
    });
    return () => { ativo = false; };
  }, [socket, conectado, salaId, receber]);

  useEffect(() => {
    if (!socket) return;
    socket.on('ao-vivo:professor', receber);
    return () => { socket.off('ao-vivo:professor', receber); };
  }, [socket, receber]);

  const enviar = useCallback(async (evento: string, payload: Record<string, unknown>) => {
    if (!socket || !salaId || ocupadoRef.current) return;
    ocupadoRef.current = true;
    setOcupado(true);
    const resposta = await emitirAoVivo<VisaoProfessor>(socket, evento, { salaId, ...payload });
    ocupadoRef.current = false;
    setOcupado(false);
    if (resposta.ok) {
      setErro(null);
      receber(resposta.visao);
    } else setErro(resposta.erro);
  }, [socket, salaId, receber]);

  const comandar = useCallback((comando: ComandoAoVivo) => enviar('ao-vivo:comando', { comando }), [enviar]);
  const remover = useCallback((participante: number) => enviar('ao-vivo:remover', { participante }), [enviar]);

  return {
    visao: visao?.dado ?? null,
    recebidoEm: visao?.recebidoEm ?? 0,
    conectado,
    erro,
    erroFatal,
    ocupado,
    comandar,
    remover,
  };
}
