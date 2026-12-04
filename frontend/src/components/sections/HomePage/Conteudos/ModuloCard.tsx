import { Pebble } from '@/components/ui/visuals/Pebble';
import { getModuleArtwork } from '@/lib/staticArtwork';
import { moduleCta, percentOf, type LearnModule } from './learnMapModel';
import { bloqueioDaTurma, textoDeBloqueio } from './lockCopy';

interface ModuloCardProps {
  item: LearnModule;
  onOpen: (moduloId: number) => void;
}

function statusLine(item: LearnModule): string {
  const { completedAulas, totalAulas } = item.modulo;
  if (item.state === 'locked') return 'Termine o módulo anterior';
  if (item.state === 'done') return 'Concluído';
  const next = item.modulo.nextAula;
  if (next && bloqueioDaTurma(next.lock_reason)) return `Próxima aula: ${textoDeBloqueio(next.lock_reason, next.opens_at).toLowerCase()}`;
  return `${completedAulas} de ${totalAulas} ${totalAulas === 1 ? 'aula' : 'aulas'}`;
}

/** Módulo na trilha: arte, nome, barrinha de aulas e uma ação. */
export function ModuloCard({ item, onOpen }: ModuloCardProps) {
  const { modulo } = item;
  const percent = percentOf(modulo.completedAulas, modulo.totalAulas);
  const head = (
    <>
      <Pebble src={getModuleArtwork(modulo)} state={item.state} pixelated className="lv-mod-art" />
      <span className="lv-mod-copy">
        <strong>{modulo.title}</strong>
        {item.state !== 'locked' && item.state !== 'done' && (
          <span className="lv-bar lv-mod-bar" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span>
        )}
        <small>{statusLine(item)}</small>
      </span>
    </>
  );

  if (item.state === 'locked') {
    return (
      <div className="lv-mod is-locked">
        {head}
        <span className="lv-sr">Bloqueado.</span>
      </div>
    );
  }

  return (
    <button
      type="button"
      className={`lv-mod is-${item.state}`}
      aria-current={item.state === 'here' ? 'step' : undefined}
      onClick={() => onOpen(modulo.id)}
    >
      {head}
      {item.state === 'here' && <span className="lv-sr">Você está aqui.</span>}
      <span className="lv-mod-go">{moduleCta(item)}</span>
    </button>
  );
}
