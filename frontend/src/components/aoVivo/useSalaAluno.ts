import { useCallback, useEffect, useRef, useState } from 'react';
import { useAoVivoSocket } from '@/hooks/useAoVivoSocket';
import { emitirAoVivo, type VisaoAluno } from '@/services/aoVivo';
import { CHAVE_CODIGO, codigoCompleto } from './aoVivoModel';

export type EtapaAluno = 'codigo' | 'entrando' | 'sala' | 'removido';

/** Código da sala em que o aluno está (sobrevive a recarregar a página, na mesma aba). */
export function codigoGuardado(): string | null {
  try {
    const valor = sessionStorage.getItem(CHAVE_CODIGO);
    return valor && codigoCompleto(valor) ? valor : null;
  } catch {
    return null;
  }
}

export function guardarCodigo(valor: string | null) {
  try {
    if (valor) sessionStorage.setItem(CHAVE_CODIGO, valor);
    else sessionStorage.removeItem(CHAVE_CODIGO);
  } catch {
    // Sem sessionStorage (modo privado): só não volta sozinho depois de recarregar.
  }
}

/**
 * Lado do aluno: entra pelo código, recebe a própria visão pelo socket e responde.
 * Se a conexão cair (ou a página recarregar), entra de novo com o mesmo código.
 */
export function useSalaAluno() {
  const [codigo, setCodigo] = useState<string | null>(codigoGuardado);
  const [etapa, setEtapa] = useState<EtapaAluno>(() => (codigoGuardado() ? 'entrando' : 'codigo'));
  const [visao, setVisao] = useState<{ dado: VisaoAluno; recebidoEm: number } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tentado, setTentado] = useState('');
  const [enviando, setEnviando] = useState(false);
  const { socket, conectado } = useAoVivoSocket(codigo !== null);
  const salaRef = useRef<string | null>(null);

  const receber = useCallback((dado: VisaoAluno) => {
    salaRef.current = dado.sala_id;
    setVisao({ dado, recebidoEm: Date.now() });
    setErro(null);
    setEtapa('sala');
    if (dado.fase === 'encerrada') guardarCodigo(null);
  }, []);

  const largar = useCallback((mensagem: string | null, proxima: EtapaAluno = 'codigo') => {
    guardarCodigo(null);
    salaRef.current = null;
    setCodigo(null);
    setVisao(null);
    setErro(mensagem);
    setEtapa(proxima);
  }, []);

  // Conectou (ou reconectou): entra de novo na sala com o código.
  useEffect(() => {
    if (!socket || !conectado || !codigo) return;
    let ativo = true;
    void emitirAoVivo<VisaoAluno>(socket, 'ao-vivo:entrar', { codigo }).then((resposta) => {
      if (!ativo) return;
      if (resposta.ok) {
        guardarCodigo(codigo);
        receber(resposta.visao);
      } else if (salaRef.current && resposta.erro.startsWith('A conexão')) {
        setErro(resposta.erro);
      } else {
        largar(resposta.erro);
      }
    });
    return () => { ativo = false; };
  }, [socket, conectado, codigo, receber, largar]);

  useEffect(() => {
    if (!socket) return;
    const aoAtualizar = (dado: VisaoAluno) => {
      if (dado && dado.sala_id === salaRef.current) receber(dado);
    };
    const aoSerRemovido = (dado: { salaId?: string }) => {
      if (dado?.salaId === salaRef.current) largar(null, 'removido');
    };
    socket.on('ao-vivo:aluno', aoAtualizar);
    socket.on('ao-vivo:removido', aoSerRemovido);
    return () => {
      socket.off('ao-vivo:aluno', aoAtualizar);
      socket.off('ao-vivo:removido', aoSerRemovido);
    };
  }, [socket, receber, largar]);

  const entrar = useCallback((valor: string) => {
    if (!codigoCompleto(valor)) return;
    setErro(null);
    setTentado(valor);
    setEtapa('entrando');
    setCodigo(valor);
  }, []);

  const responder = useCallback(async (alternativa: number) => {
    const atual = visao?.dado;
    if (!socket || !atual || atual.fase !== 'pergunta' || atual.pausada || atual.minha_resposta !== null || enviando) return;
    setEnviando(true);
    // Mostra a escolha na hora; a visão do servidor confirma (ou desfaz, se a pergunta já fechou).
    setVisao({ dado: { ...atual, minha_resposta: alternativa }, recebidoEm: visao.recebidoEm });
    const resposta = await emitirAoVivo<VisaoAluno>(socket, 'ao-vivo:responder', { pergunta: atual.indice, alternativa });
    setEnviando(false);
    if (resposta.ok) {
      receber(resposta.visao);
    } else {
      setErro(resposta.erro);
      if (resposta.erro.includes('já respondeu')) return;
      setVisao((anterior) => (anterior && anterior.dado.indice === atual.indice && anterior.dado.fase === 'pergunta' ? { ...anterior, dado: { ...anterior.dado, minha_resposta: null } } : anterior));
    }
  }, [socket, visao, enviando, receber]);

  const sair = useCallback(() => {
    if (socket?.connected) socket.emit('ao-vivo:sair');
    largar(null);
  }, [socket, largar]);

  return { etapa, tentado, visao: visao?.dado ?? null, recebidoEm: visao?.recebidoEm ?? 0, erro, conectado, enviando, entrar, responder, sair, recomecar: () => largar(null) };
}
