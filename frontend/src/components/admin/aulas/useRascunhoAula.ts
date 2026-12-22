import { useCallback, useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import type { AulaDocumento } from '@/lib/aulaDocumento/contrato';
import { detalheAula, salvarRascunho, type AulaDetalheAdmin, type ErroDocumento } from '@/services/adminAulas';
import { mensagemDeErro } from '@/components/admin/turmas/turmaUi';
import type { HabilidadeBncc } from '@/services/bncc';

export type EstadoSalvamento = 'salvo' | 'pendente' | 'salvando' | 'erro' | 'conflito';

const ESPERA_MS = 1200;

function errosDaResposta(error: unknown): ErroDocumento[] {
  if (!isAxiosError(error)) return [];
  const erros: unknown = (error.response?.data as { erros?: unknown } | undefined)?.erros;
  return Array.isArray(erros) ? erros.filter((e): e is ErroDocumento => typeof e?.caminho === 'string' && typeof e?.mensagem === 'string') : [];
}

/**
 * Carrega a aula e guarda o rascunho sozinho, um pouco depois da última edição.
 * Salvamentos nunca correm em paralelo: a revisão de um vai no próximo. 409 = outra aba mudou a aula.
 */
export function useRascunhoAula(aulaId: number) {
  const [detalhe, setDetalhe] = useState<AulaDetalheAdmin | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [documento, setDocumento] = useState<AulaDocumento | null>(null);
  const [estado, setEstado] = useState<EstadoSalvamento>('salvo');
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [erros, setErros] = useState<ErroDocumento[]>([]);
  const [pendencias, setPendencias] = useState<ErroDocumento[]>([]);
  const [bncc, setBncc] = useState<HabilidadeBncc[]>([]);
  const revisao = useRef(0);
  /** Habilidades da BNCC do rascunho: salvas junto com o documento. */
  const bnccAtual = useRef<HabilidadeBncc[]>([]);
  const atual = useRef<AulaDocumento | null>(null);
  const sujo = useRef(false);
  const emVoo = useRef<Promise<void> | null>(null);
  const timer = useRef<number>();

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErroCarga(null);
    try {
      const dados = await detalheAula(aulaId);
      setDetalhe(dados);
      revisao.current = dados.rascunho?.revisao ?? 0;
      atual.current = dados.rascunho?.documento ?? null;
      bnccAtual.current = dados.rascunho?.bncc ?? [];
      sujo.current = false;
      setDocumento(atual.current);
      setBncc(bnccAtual.current);
      setPendencias(dados.pendencias);
      setErros([]);
      setEstado('salvo');
      setMensagem(null);
    } catch (error) {
      setErroCarga(mensagemDeErro(error, 'Não foi possível abrir a aula.'));
    } finally {
      setCarregando(false);
    }
  }, [aulaId]);

  useEffect(() => { void carregar(); }, [carregar]);

  const salvarAgora = useCallback(async (): Promise<boolean> => {
    window.clearTimeout(timer.current);
    if (emVoo.current) await emVoo.current;
    if (!sujo.current || !atual.current) return !sujo.current;
    const enviado = atual.current;
    const habilidades = bnccAtual.current.map((h) => h.id);
    sujo.current = false;
    setEstado('salvando');
    let ok = false;
    emVoo.current = (async () => {
      try {
        const salvo = await salvarRascunho(aulaId, revisao.current, enviado, habilidades);
        revisao.current = salvo.revisao;
        setPendencias(salvo.pendencias);
        setErros([]);
        setMensagem(null);
        ok = true;
        setEstado(sujo.current ? 'pendente' : 'salvo');
      } catch (error) {
        sujo.current = true;
        const status = isAxiosError(error) ? error.response?.status : undefined;
        setErros(errosDaResposta(error));
        setEstado(status === 409 ? 'conflito' : 'erro');
        setMensagem(mensagemDeErro(error, 'Não foi possível salvar o rascunho.'));
      }
    })();
    await emVoo.current;
    emVoo.current = null;
    if (ok && sujo.current) return salvarAgora();
    return ok;
  }, [aulaId]);

  const editar = useCallback((proximo: AulaDocumento) => {
    atual.current = proximo;
    sujo.current = true;
    setDocumento(proximo);
    setEstado((e) => (e === 'conflito' ? e : 'pendente'));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { void salvarAgora(); }, ESPERA_MS);
  }, [salvarAgora]);

  const editarBncc = useCallback((lista: HabilidadeBncc[]) => {
    bnccAtual.current = lista;
    setBncc(lista);
    if (atual.current) editar(atual.current);
  }, [editar]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return {
    detalhe, carregando, erroCarga, documento, estado, mensagem, erros, pendencias, bncc,
    revisao: () => revisao.current,
    editar, editarBncc, salvarAgora, recarregar: carregar,
    atualizarAula: (aula: AulaDetalheAdmin['aula']) => setDetalhe((d) => (d ? { ...d, aula } : d)),
  };
}

export type RascunhoAula = ReturnType<typeof useRascunhoAula>;
