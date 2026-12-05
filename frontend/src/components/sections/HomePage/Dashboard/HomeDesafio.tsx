import { AppButton } from '@/components/ui/buttons/AppButton';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { meuDesafio, type DesafioDoAluno, type MedalhaDaTurma } from '@/services/desafios';
import { textoDaAjuda, textoDaMeta, textoDasMedalhas, textoDoPrazo } from './homeDesafioModel';

const MEDALHAS_VISIVEIS = 6;

function Medalha({ medalha }: { medalha: MedalhaDaTurma }) {
  const dia = medalha.semana_inicio.slice(8, 10);
  const mes = medalha.semana_inicio.slice(5, 7);
  return (
    <li className="hv-medal is-small" title={`${medalha.jogo_nome} · semana ${medalha.rotulo_semana}`} aria-label={`Medalha de ${medalha.jogo_nome}, semana ${medalha.rotulo_semana}`}>
      <small aria-hidden="true">SEM</small><b aria-hidden="true">{dia}/{mes}</b>
    </li>
  );
}

function Progresso({ desafio, concluido }: { desafio: DesafioDoAluno; concluido: boolean }) {
  const valor = `${desafio.total} de ${desafio.meta} partidas da turma`;
  return (
    <div className="hv-challenge-copy">
      <p className="hv-challenge-game">Jogo: <strong>{desafio.jogo_nome}</strong></p>
      <div className="hv-xp-line">
        <strong>{desafio.total} / {desafio.meta} partidas</strong>
        <span>{textoDaMeta(desafio.total, desafio.meta, concluido)}</span>
      </div>
      <div className="hv-track" role="progressbar" aria-label="Progresso da turma no desafio" aria-valuemin={0} aria-valuemax={100} aria-valuenow={desafio.percentual} aria-valuetext={valor} title={valor}>
        <span className="hv-track-fill" style={{ width: `${desafio.percentual}%` }} />
        <i aria-hidden="true" />
      </div>
      <p className="hv-challenge-help">{textoDaAjuda(desafio.minhas_partidas, desafio.teto_por_aluno)}</p>
    </div>
  );
}

function Medalhas({ medalhas }: { medalhas: MedalhaDaTurma[] }) {
  if (!medalhas.length) return null;
  return (
    <div className="hv-challenge-medals">
      <ul aria-label="Medalhas da turma">{medalhas.slice(0, MEDALHAS_VISIVEIS).map((medalha) => <Medalha key={medalha.id} medalha={medalha} />)}</ul>
      <p className="hv-muted">{textoDasMedalhas(medalhas.length)}</p>
    </div>
  );
}

/** Desafio da semana da turma: progresso de todos e a ajuda do aluno. Some sem desafio. */
export function HomeDesafio({ onOpenJogos }: { onOpenJogos: () => void }) {
  const { user } = useCurrentUser();
  const { data } = useCachedQuery('meu-desafio', meuDesafio, { staleTime: 60_000, refetchInterval: 300_000, enabled: user?.role === 'user' });
  const desafio = data?.atual;
  if (!desafio) return null;
  const concluido = desafio.status === 'concluido';
  const medalhas = data?.medalhas ?? [];
  return (
    <section className={`hv-card hv-tasks hv-challenge${concluido ? ' is-done' : ''}`} aria-labelledby="hv-challenge-title">
      <div className="hv-tasks-head">
        <div><p className="hv-eyebrow">Toda a turma junta</p><h2 id="hv-challenge-title" className="hv-display">Desafio da semana</h2></div>
        <span className="hv-tasks-count">{textoDoPrazo(desafio.termina_em)}</span>
      </div>
      <div className="hv-challenge-body">
        {concluido && <div className="hv-medal" role="img" aria-label="Medalha da turma"><small>MEDALHA</small><b>{Math.max(1, medalhas.length)}</b></div>}
        <Progresso desafio={desafio} concluido={concluido} />
        <AppButton variant="chunky" tone={concluido ? 'ghost' : 'yellow'} size="sm" className="hv-task-cta" aria-label={`Jogar ${desafio.jogo_nome}`} onClick={onOpenJogos}>
          {concluido ? 'Jogar mais' : 'Jogar agora'}
        </AppButton>
      </div>
      <Medalhas medalhas={medalhas} />
    </section>
  );
}
