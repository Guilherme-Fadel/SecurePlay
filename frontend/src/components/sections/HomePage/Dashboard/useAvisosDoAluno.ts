import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { guardarCodigo } from '@/components/aoVivo/useSalaAluno';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { paths } from '@/lib/appPaths';
import { minhaSalaAoVivo } from '@/services/aoVivo';
import { meuDesafio } from '@/services/desafios';
import { minhasTarefas } from '@/services/tarefas';
import type { DadosDosAvisos } from './homeAvisosModel';

const POUCO = { staleTime: 60_000, refetchInterval: 300_000 };
/** A sala ao vivo muda na hora da aula: confere mais vezes enquanto a Home está aberta. */
const SALA = { staleTime: 15_000, refetchInterval: 30_000 };

/** Sala ao vivo, tarefas e desafio do aluno logado (só papel aluno). */
export function useAvisosDoAluno(): DadosDosAvisos & { aluno: boolean; usuarioId: number | null; pronto: boolean; medalhas: number } {
  const { user } = useCurrentUser();
  const aluno = user?.role === 'user';
  const tarefas = useCachedQuery('minhas-tarefas', minhasTarefas, { ...POUCO, enabled: aluno });
  const desafio = useCachedQuery('meu-desafio', meuDesafio, { ...POUCO, enabled: aluno });
  const sala = useCachedQuery('minha-sala-ao-vivo', minhaSalaAoVivo, { ...SALA, enabled: aluno });
  return {
    aluno,
    usuarioId: user?.userId ?? null,
    // Só avisa depois de as três respostas chegarem (ou falharem): sem janela que pisca e reabre.
    pronto: aluno && !tarefas.loading && !desafio.loading && !sala.loading,
    sala: sala.data?.sala ?? null,
    tarefas: tarefas.data?.pendentes ?? [],
    desafio: desafio.data?.atual ?? null,
    medalhas: desafio.data?.medalhas.length ?? 0,
  };
}

/** Entra na sala da turma sem digitar o código: a tela da sala lê o código guardado e entra sozinha. */
export function useEntrarNaSala() {
  const navigate = useNavigate();
  return useCallback((codigo: string) => {
    guardarCodigo(codigo);
    navigate(paths.jogos(), { state: { aoVivo: true } });
  }, [navigate]);
}
