import { useNavigate } from 'react-router-dom';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { paths } from '@/lib/appPaths';

/** Atalho para a sala ao vivo (só aluno): o professor mostra o código no telão e o aluno entra por aqui. */
export function HomeAoVivo() {
  const { user } = useCurrentUser();
  const navigate = useNavigate();
  if (user?.role !== 'user') return null;
  return (
    <section className="hv-card hv-tasks hv-live" aria-labelledby="hv-live-title">
      <div className="hv-live-body">
        <div>
          <p className="hv-eyebrow">Quiz com a turma</p>
          <h2 id="hv-live-title" className="hv-display">Sala ao vivo</h2>
          <p className="hv-live-help">O professor mostrou um código no telão? Entre e jogue junto com a turma!</p>
        </div>
        <AppButton variant="chunky" tone="blue" size="sm" className="hv-task-cta" onClick={() => navigate(paths.jogos(), { state: { aoVivo: true } })}>Entrar na sala ao vivo</AppButton>
      </div>
    </section>
  );
}
