import { AppButton } from '@/components/ui/buttons/AppButton';
import type { DesafioDoAluno } from '@/services/desafios';
import { textoDaAjuda, textoDaMeta, textoDoPrazo } from './homeDesafioModel';

/** Barra de progresso da turma no desafio. */
export function TrilhaDoDesafio({ desafio }: { desafio: DesafioDoAluno }) {
  const valor = `${desafio.total} de ${desafio.meta} partidas da turma`;
  return (
    <div className="hv-track" role="progressbar" aria-label="Progresso da turma no desafio" aria-valuemin={0} aria-valuemax={100} aria-valuenow={desafio.percentual} aria-valuetext={valor} title={valor}>
      <span className="hv-track-fill" style={{ width: `${desafio.percentual}%` }} />
      <i aria-hidden="true" />
    </div>
  );
}

/** Um desafio na janela "Desafios da semana" (quando há mais de um). */
export function DesafioItem({ desafio, onJogar }: { desafio: DesafioDoAluno; onJogar: () => void }) {
  const concluido = desafio.status === 'concluido';
  return (
    <li className="hv-task hv-challenge-item">
      <div className="hv-task-copy">
        <span className="hv-task-name"><strong data-ouvir="">{desafio.jogo_nome}</strong></span>
        <small data-ouvir="">{desafio.total} / {desafio.meta} partidas · {textoDoPrazo(desafio.termina_em)}</small>
        <TrilhaDoDesafio desafio={desafio} />
        <p className="hv-task-note" data-ouvir="">{textoDaMeta(desafio.total, desafio.meta, concluido)} {textoDaAjuda(desafio.minhas_partidas, desafio.teto_por_aluno)}</p>
      </div>
      <AppButton variant="chunky" tone={concluido ? 'ghost' : 'yellow'} size="sm" className="hv-task-cta" aria-label={`Jogar ${desafio.jogo_nome}`} onClick={onJogar}>
        {concluido ? 'Jogar mais' : 'Jogar agora'}
      </AppButton>
    </li>
  );
}
