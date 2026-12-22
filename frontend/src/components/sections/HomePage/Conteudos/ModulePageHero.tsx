import type { CSSProperties } from 'react';
import { ArrowLeft, Check, Play } from 'lucide-react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { Pebble } from '@/components/ui/visuals/Pebble';
import { getModuleArtwork } from '@/lib/staticArtwork';
import type { ModuloDetalhes } from '@/services/conteudo';
import { formatModuleNumber, type ModulePageData } from './ModulePageModel';
import { ModuleCertificateAction } from './ModuleCertificateAction';

/** Volta um nível na hierarquia: módulo → lista do Aprender. */
export function ModuleBackLink({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" className="mv-back" onClick={onBack}>
      <ArrowLeft size={16} strokeWidth={2.6} aria-hidden="true" />
      Voltar para os módulos
    </button>
  );
}

interface ModulePageHeroProps {
  modulo: ModuloDetalhes;
  page: ModulePageData;
  /** Posição na trilha (mesma fonte da lista do Aprender); null enquanto a lista não chegou. */
  number: number | null;
  onSelectAula: (aulaId: number) => void;
}

/** Card na cor da escola: identificação, total de aulas e XP, progresso e a próxima aula. */
export function ModulePageHero({ modulo, page, number, onSelectAula }: ModulePageHeroProps) {
  const { completed, total } = page;
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  const eyebrow = [number ? `Módulo ${formatModuleNumber(number)}` : 'Módulo', page.levelLabel].filter(Boolean).join(' · ');
  return (
    <section className="mv-hero" aria-labelledby="mv-hero-title">
      <Pebble className="mv-hero-pebble" src={getModuleArtwork(modulo)} state="done" />
      <div className="mv-hero-copy">
        <p className="mv-eyebrow">{eyebrow}</p>
        <h1 id="mv-hero-title" className="mv-display">{modulo.title}</h1>
        {modulo.description && <p className="mv-hero-desc">{modulo.description}</p>}
        <p className="mv-hero-sum">
          {formatModuleNumber(total)} {total === 1 ? 'aula' : 'aulas'} · {formatModuleNumber(modulo.xp_total + modulo.xp_bonus)} XP
        </p>
      </div>
      <div className="mv-hero-side">
        <p className="mv-display mv-count">{formatModuleNumber(completed)}/{formatModuleNumber(total)} <small>{total === 1 ? 'aula' : 'aulas'}</small></p>
        <div
          className="mv-track"
          role="progressbar"
          aria-label="Aulas concluídas no módulo"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-valuetext={`${completed} de ${total} aulas concluídas`}
          style={{ '--mv-steps': Math.max(total, 1) } as CSSProperties}
        >
          <span className="mv-track-fill" style={{ width: `${percent}%` }} />
          <i aria-hidden="true" />
        </div>
        <HeroAction moduloId={modulo.id} page={page} onSelectAula={onSelectAula} />
      </div>
    </section>
  );
}

function HeroAction({ moduloId, page, onSelectAula }: Pick<ModulePageHeroProps, 'page' | 'onSelectAula'> & { moduloId: number }) {
  const { next } = page;
  if (next) return (
    <AppButton variant="chunky" tone="yellow" size="md" icon={<Play size={18} fill="currentColor" aria-hidden="true" />} onClick={() => onSelectAula(next.aula.id)}>
      {page.started ? `Continuar aula ${next.number}` : `Começar aula ${next.number}`}
    </AppButton>
  );
  if (page.finished) return <>
    <p className="mv-hero-done"><Check size={18} strokeWidth={3} aria-hidden="true" />Módulo concluído</p>
    <ModuleCertificateAction moduloId={moduloId} />
  </>;
  return page.total > 0 ? <p className="mv-hero-note">Nenhuma aula liberada agora.</p> : null;
}
