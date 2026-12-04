import { RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { BrandCharacter } from '@/components/shared/BrandCharacter';

interface RankingStateProps {
  title: string;
  children: ReactNode;
  kind?: 'status' | 'alert';
  onRetry?: () => void;
  /** Dentro do cartão do placar: sem cartão próprio. */
  inline?: boolean;
}

/**
 * Palco sem ninguém (classificação vazia): mesma moldura e tamanho do palco do Hall da Fama, para a
 * tela não trocar de duas colunas para uma quando o resultado chega vazio. A explicação fica no placar.
 */
export function RankingEmptyStage({ seasonLabel }: { seasonLabel: string }) {
  return (
    <section className="hall" aria-hidden="true">
      <div className="hall-stage hall-stage--empty">
        <p className="hall-season rk-display">{seasonLabel}</p>
        <span className="hall-empty-pet"><BrandCharacter expression="curious" /></span>
        <p className="hall-empty-copy rk-display">Palco livre</p>
      </div>
    </section>
  );
}

/** Estados explícitos (erro, vazio, histórico indisponível) no lugar da lista do placar. */
export function RankingState({ title, children, kind = 'status', onRetry, inline = false }: RankingStateProps) {
  return (
    <section className={inline ? 'rk-state is-inline' : 'rk-card rk-state'} role={kind} aria-labelledby="rk-state-title">
      <span className="rk-state-pet" aria-hidden="true">
        <BrandCharacter expression={kind === 'alert' ? 'surprised' : 'curious'} />
      </span>
      <div className="rk-state-copy">
        <h2 id="rk-state-title" className="rk-card-title">{title}</h2>
        <p className="rk-muted">{children}</p>
        {onRetry && <AppButton variant="chunky" tone="ghost" size="sm" icon={<RotateCcw size={16} aria-hidden="true" />} onClick={onRetry}>Tentar novamente</AppButton>}
      </div>
    </section>
  );
}
