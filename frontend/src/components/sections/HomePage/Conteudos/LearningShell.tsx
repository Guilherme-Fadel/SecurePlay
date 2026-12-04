import { ArrowLeft, Maximize, Star, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { ModuloDetalhes } from '@/services/conteudo';
import { LESSON_TYPE_LABEL, formatXp, lessonPosition, type LessonType } from './lessonContext';
import '@/styles/lesson.css';

const fullscreenOn = () => typeof document !== 'undefined' && !!document.fullscreenElement;

/**
 * Modo foco: no computador também pede tela cheia ao navegador (quando ele
 * deixa). Esc sai: com tela cheia o navegador consome a tecla e avisa pelo
 * `fullscreenchange`; sem ela, o próprio keydown fecha. Ao sair da aula,
 * a tela cheia é desfeita.
 */
function useFocusMode(
  focused: boolean,
  setFocused: (value: boolean) => void,
  focusButtonRef: RefObject<HTMLButtonElement | null>,
  shellRef: RefObject<HTMLDivElement | null>,
) {
  const ownsFullscreen = useRef(false);

  const enter = useCallback(() => {
    setFocused(true);
    const root = document.documentElement;
    if (!root.requestFullscreen || fullscreenOn()) return;
    root.requestFullscreen({ navigationUI: 'hide' })
      .then(() => { ownsFullscreen.current = true; })
      .catch(() => { /* Navegador recusou: segue só com a tela cobrindo o app. */ });
  }, [setFocused]);

  const exit = useCallback(() => {
    setFocused(false);
    if (ownsFullscreen.current && fullscreenOn()) void document.exitFullscreen().catch(() => {});
    ownsFullscreen.current = false;
    requestAnimationFrame(() => focusButtonRef.current?.focus());
  }, [setFocused, focusButtonRef]);

  useEffect(() => {
    if (!focused) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      exit();
    };
    const onFullscreen = () => { if (!fullscreenOn() && ownsFullscreen.current) exit(); };
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFullscreen);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    shellRef.current?.scrollTo({ top: 0 });
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFullscreen);
      document.body.style.overflow = overflow;
    };
  }, [focused, exit, shellRef]);

  // Saiu da aula (voltar, próxima aula): desfaz a tela cheia que esta aula pediu.
  useEffect(() => () => {
    if (ownsFullscreen.current && fullscreenOn()) void document.exitFullscreen().catch(() => {});
  }, []);

  return { enter, exit };
}

interface LearningShellProps {
  aulaId: number;
  title: string;
  type: LessonType;
  xp: number;
  /** Minutos; o chip só aparece quando > 0. */
  duration?: number;
  /** Tamanho da aula, como "4 etapas + quiz". */
  sizeLabel?: string | null;
  modulo: ModuloDetalhes | null;
  onBack: () => void;
  progress: number;
  progressLabel: string;
  steps?: ReactNode;
  children: ReactNode;
  aside?: ReactNode;
  footer?: ReactNode;
}

/**
 * Casca da aula: voltar ao módulo, título, chips, botão do modo foco, etapas,
 * conteúdo, aside e rodapé. No modo foco a aula cobre a tela toda (menu
 * incluído) e só sobram a barra de cima (sair + progresso) e o conteúdo.
 */
export function LearningShell({
  aulaId,
  title,
  type,
  xp,
  duration = 0,
  sizeLabel,
  modulo,
  onBack,
  progress,
  progressLabel,
  steps,
  children,
  aside,
  footer,
}: LearningShellProps) {
  const safeProgress = Math.max(0, Math.min(100, Math.round(progress)));
  const [focused, setFocused] = useState(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const focusButtonRef = useRef<HTMLButtonElement>(null);
  const position = lessonPosition(modulo, aulaId);
  const positionLabel = position.number ? `Aula ${position.number} de ${position.total}` : LESSON_TYPE_LABEL[type];

  const { enter, exit } = useFocusMode(focused, setFocused, focusButtonRef, shellRef);

  return (
    <div ref={shellRef} className={`lesson-v ${focused ? 'is-focused' : ''}`}>
      {focused && (
        <div className="lesson-focusbar">
          <button type="button" className="lesson-focus-exit" onClick={exit} aria-label="Sair do modo foco">
            <X size={22} strokeWidth={3} aria-hidden="true" />
          </button>
          <p className="lesson-focus-title">{title}</p>
          <div className="lesson-progress-bar" role="progressbar" aria-label={progressLabel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={safeProgress}>
            <span style={{ width: `${safeProgress}%` }} />
          </div>
        </div>
      )}
      <button type="button" className="lesson-back" onClick={onBack}>
        <ArrowLeft size={16} strokeWidth={2.6} aria-hidden="true" />Voltar ao módulo
      </button>

      <header className="lesson-head">
        <div>
          <p className="lesson-eyebrow">{positionLabel}</p>
          <h1 className="lesson-display">{title}</h1>
          <div className="lesson-meta">
            <span className={`lesson-chip is-${type}`}>{LESSON_TYPE_LABEL[type]}</span>
            {sizeLabel && <span>{sizeLabel}</span>}
            {duration > 0 && <span>{duration} min</span>}
            <span className="lesson-xp"><Star size={15} fill="var(--sp-yellow)" stroke="var(--sp-black)" strokeWidth={1.6} aria-hidden="true" />{formatXp(xp)} XP</span>
          </div>
        </div>
        <button ref={focusButtonRef} type="button" className="lesson-focus-toggle" onClick={enter}>
          <Maximize size={16} aria-hidden="true" />
          Modo foco
        </button>
      </header>

      {!focused && steps}

      <div className="lesson-layout">
        <main className="lesson-main">
          {children}
          {footer && <footer className="lesson-footer">{footer}</footer>}
        </main>
        {aside && !focused && <aside className="lesson-aside" aria-label="Sua posição na trilha">{aside}</aside>}
      </div>
    </div>
  );
}
