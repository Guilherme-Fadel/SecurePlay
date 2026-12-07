import { useCurrentUser } from '@/hooks/useCurrentUser';
import { ehSomenteLeitura } from '@/lib/papeis';

/** Suporte da plataforma: esconde os botões de escrita (o backend recusa com 403). */
export function useSomenteLeitura(): boolean {
  const { user } = useCurrentUser();
  return ehSomenteLeitura(user);
}
