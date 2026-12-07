import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { MotionConfig } from 'framer-motion';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useAcessibilidadePreferencias } from '@/hooks/useAcessibilidadePreferencias';
import { PREFERENCIAS_PADRAO, type PreferenciasAcessibilidade } from '@/lib/acessibilidade';
import { leituraSuportada, pararLeitura } from '@/lib/leituraVoz';
import '@/styles/acessibilidade.css';

interface AcessibilidadeValor {
  prefs: PreferenciasAcessibilidade;
  atualizar: (parcial: Partial<PreferenciasAcessibilidade>) => Promise<boolean>;
  /** O navegador tem Web Speech API (sem ela, a opção e os botões de ouvir somem). */
  vozDisponivel: boolean;
}

const AcessibilidadeContext = createContext<AcessibilidadeValor>({
  prefs: PREFERENCIAS_PADRAO,
  atualizar: () => Promise.resolve(false),
  vozDisponivel: false,
});

/**
 * Preferências de acessibilidade (P10) para o app inteiro: atributos no <html>
 * (lidos por styles/acessibilidade.css) e MotionConfig para as animações do
 * framer-motion. "Menos animações" desligado segue o aparelho (reducedMotion "user").
 */
export function AcessibilidadeProvider({ children }: { children: ReactNode }) {
  const { user, status } = useCurrentUser();
  const { prefs, atualizar } = useAcessibilidadePreferencias({ status, userId: user?.userId ?? null });
  const vozDisponivel = useMemo(() => leituraSuportada(), []);

  useEffect(() => {
    if (!prefs.leitura_voz) pararLeitura();
  }, [prefs.leitura_voz]);

  useEffect(() => {
    if (status === 'unauthenticated') pararLeitura();
  }, [status]);

  const valor = useMemo(() => ({ prefs, atualizar, vozDisponivel }), [prefs, atualizar, vozDisponivel]);
  return (
    <AcessibilidadeContext.Provider value={valor}>
      <MotionConfig reducedMotion={prefs.menos_animacoes ? 'always' : 'user'}>{children}</MotionConfig>
    </AcessibilidadeContext.Provider>
  );
}

export function useAcessibilidade() {
  return useContext(AcessibilidadeContext);
}
