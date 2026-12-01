import { cn } from '@/lib/utils';
import '@/styles/loading-indicator.css';

interface LoadingIndicatorProps {
  /** Lido por leitores de tela; não aparece na tela (ex.: "Carregando turma"). */
  label: string;
  /**
   * `fill` (padrão): ocupa a área disponível (card, aba, lista) e centraliza as bolinhas nela.
   * `page`: página inteira ainda sem conteúdo; centraliza na altura visível da tela.
   * `inline`: só as bolinhas, para caber numa linha ou num botão.
   */
  layout?: 'fill' | 'page' | 'inline';
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Carregamento padrão do app: três bolinhas pulando, centralizadas no componente que espera.
 * Mudanças de estilo ficam em `loading-indicator.css` e valem para todas as telas.
 */
export function LoadingIndicator({ label, layout = 'fill', size = 'md', className }: LoadingIndicatorProps) {
  return (
    <span className={cn('loading-indicator', `loading-indicator--${layout}`, `loading-indicator--${size}`, className)} role="status" aria-busy="true">
      <span className="loading-indicator-dots" aria-hidden="true"><i /><i /><i /></span>
      <span className="loading-indicator-label">{label}</span>
    </span>
  );
}
