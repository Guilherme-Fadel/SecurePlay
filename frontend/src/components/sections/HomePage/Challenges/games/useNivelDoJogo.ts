import { useCallback, useEffect, useState } from 'react';
import { ehNivelJogo, rotuloDoNivel, type NivelJogo, type NivelVisivel } from '@/lib/nivelJogo';

/**
 * Nível do aluno no jogo aberto (J8). Começa com o do catálogo e segue o que o servidor
 * devolver no início e no fim da partida, para o "Jogar de novo" já mostrar o nível novo.
 * O cliente nunca escolhe o nível: só exibe.
 */
export function useNivelDoJogo(inicial?: NivelVisivel) {
    const [nivel, setNivel] = useState<NivelJogo | null>(inicial?.nivel ?? null);
    const atualizar = useCallback((vindo?: { nivel: number } | null) => {
        if (vindo && ehNivelJogo(vindo.nivel))
            setNivel(vindo.nivel);
    }, []);
    // Catálogo recarregado depois da partida.
    const doCatalogo = inicial?.nivel;
    useEffect(() => {
        if (doCatalogo !== undefined)
            atualizar({ nivel: doCatalogo });
    }, [doCatalogo, atualizar]);
    return { nivel, rotulo: nivel ? rotuloDoNivel(nivel) : null, atualizar };
}
