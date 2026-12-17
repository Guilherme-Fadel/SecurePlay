import { useRef, useState, type ReactNode } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { Modal } from '@/components/ui/modal';
import { useTelaPequena } from '@/hooks/useTelaPequena';
import { cn } from '@/lib/utils';

interface AppFiltrosCompactosProps {
  children: ReactNode;
  /** Quantos filtros estão fora do padrão: aparece no botão. */
  ativos?: number;
  /** Limpa os filtros. Em tela grande vira o botão "Limpar filtros" no fim da linha. */
  onLimpar?: () => void;
  /** Em tela grande, quando mostrar "Limpar filtros" (padrão: com filtro em uso). Ex.: também com busca. */
  limparNaLinha?: boolean;
  rotulo?: string;
  className?: string;
}

/**
 * Filtros de uma lista. Em tela grande ficam na linha, como sempre; no celular viram um botão só
 * ("Filtros", com quantos estão em uso) que abre uma janela com os mesmos campos. A busca fica fora
 * deste componente, sempre à vista. Os campos aplicam na hora; "Ver resultados" só fecha a janela.
 */
export function AppFiltrosCompactos({ children, ativos = 0, onLimpar, limparNaLinha = ativos > 0, rotulo = 'Filtros', className }: AppFiltrosCompactosProps) {
  const pequena = useTelaPequena();
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  if (!pequena) return <>{children}{onLimpar && limparNaLinha && <AppButton variant="ghost" size="sm" onClick={onLimpar}>Limpar filtros</AppButton>}</>;
  return <>
    <button ref={botao} type="button" className={cn('app-filtros-botao', ativos > 0 && 'is-active', className)} aria-haspopup="dialog" onClick={() => setAberto(true)}>
      <SlidersHorizontal size={16} aria-hidden="true" />
      <span>{rotulo}</span>
      {ativos > 0 && <span className="app-filtros-contagem" aria-label={ativos === 1 ? '1 filtro em uso' : `${ativos} filtros em uso`}>{ativos}</span>}
    </button>
    <Modal open={aberto} onClose={() => setAberto(false)} title={rotulo} maxWidth="440px" returnFocusRef={botao}>
      <div className="app-filtros-painel">{children}</div>
      <div className="app-filtros-acoes">
        {onLimpar && ativos > 0 && <AppButton variant="ghost" onClick={onLimpar}>Limpar filtros</AppButton>}
        <AppButton onClick={() => setAberto(false)}>Ver resultados</AppButton>
      </div>
    </Modal>
  </>;
}
