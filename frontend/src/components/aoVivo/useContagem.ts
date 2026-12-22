import { useEffect, useState } from 'react';
import { restanteMs } from '@/services/aoVivo';
import { segundosDe } from './aoVivoModel';

interface Relogio {
  fase: string;
  pausada: boolean;
  fecha_em: number | null;
  restante_ms: number | null;
  agora: number;
}

/**
 * Segundos que faltam na pergunta aberta, pelo relógio do servidor (`agora` da visão).
 * `recebidoEm` é o Date.now() local de quando a visão chegou. Pausada: o tempo guardado.
 */
export function useContagem(relogio: Relogio | null, recebidoEm: number): number {
  const calcular = () => {
    if (!relogio || relogio.fase !== 'pergunta') return 0;
    if (relogio.pausada) return segundosDe(relogio.restante_ms ?? 0);
    return segundosDe(restanteMs(relogio.fecha_em, relogio.agora, recebidoEm));
  };
  const [segundos, setSegundos] = useState(calcular);
  const ativo = !!relogio && relogio.fase === 'pergunta' && !relogio.pausada;
  useEffect(() => {
    setSegundos(calcular());
    if (!ativo) return;
    const id = window.setInterval(() => setSegundos(calcular()), 250);
    return () => window.clearInterval(id);
  }, [ativo, relogio?.fecha_em, relogio?.agora, relogio?.restante_ms, relogio?.fase, recebidoEm]);
  return segundos;
}
