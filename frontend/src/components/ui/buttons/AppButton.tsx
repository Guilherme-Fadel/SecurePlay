import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useCliqueUnico, type CliqueTalvezAssincrono } from '@/hooks/useEnvio';

type AppButtonVariant = 'primary' | 'secondary' | 'ghost' | 'soft';
type AppButtonSize = 'sm' | 'control' | 'md';
export type AppChunkyTone = 'yellow' | 'blue' | 'ghost';
export type AppChunkySize = 'sm' | 'md' | 'big';

interface AppButtonBaseProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  icon?: ReactNode;
  /** Se devolver uma Promise, o botão fica desabilitado até ela terminar (sem clique duplo). */
  onClick?: CliqueTalvezAssincrono;
  /** Envio em andamento controlado de fora (ex.: submit de formulário): desabilita e marca `aria-busy`. */
  pendente?: boolean;
}

interface AppStandardButtonProps extends AppButtonBaseProps {
  variant?: AppButtonVariant;
  size?: AppButtonSize;
  tone?: never;
}

/** Botão da identidade: borda de 3px, sombra dura e afundamento ao pressionar.
 *  `yellow` usa a paleta fixa da marca; `blue` segue `--primary` (cor da escola). */
interface AppChunkyButtonProps extends AppButtonBaseProps {
  variant: 'chunky';
  tone?: AppChunkyTone;
  size?: AppChunkySize;
}

type AppButtonProps = AppStandardButtonProps | AppChunkyButtonProps;

function variantClasses(
  variant: AppButtonVariant | 'chunky' = 'primary',
  size: AppButtonSize | AppChunkySize = 'md',
  tone: AppChunkyTone = 'yellow',
): string[] {
  if (variant === 'chunky') {
    const chunkySize = size === 'control' ? 'md' : size;
    return ['app-button--chunky', `app-button--chunky-${tone}`, `app-button--chunky-${chunkySize}`];
  }
  const standardSize = size === 'big' ? 'md' : size;
  return [`app-button--${variant}`, `app-button--${standardSize}`];
}

export function AppButton({
  children,
  className,
  variant,
  size,
  tone,
  icon,
  type = 'button',
  onClick,
  pendente = false,
  disabled,
  ...props
}: AppButtonProps) {
  const clique = useCliqueUnico(onClick);
  const ocupado = pendente || clique.pendente;
  return (
    <button
      type={type}
      className={cn('app-button', ...variantClasses(variant, size, tone), className)}
      {...props}
      onClick={clique.handleClick}
      disabled={disabled || ocupado}
      aria-busy={ocupado || undefined}
    >
      {icon}
      <span>{children}</span>
    </button>
  );
}
