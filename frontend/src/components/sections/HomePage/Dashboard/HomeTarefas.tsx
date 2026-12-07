import { useRef } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { OuvirButton } from '@/components/shared/OuvirButton';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { minhasTarefas, type TarefaDoAluno } from '@/services/tarefas';
import { prazoDoAluno, resumoFeitas, rotuloDoTipo } from './homeTarefasModel';

const VISIVEIS = 4;

interface HomeTarefasProps {
  onOpenAula: (moduloId: number, aulaId: number) => void;
  onOpenJogos: () => void;
}

function TarefaItem({ tarefa, onOpenAula, onOpenJogos }: { tarefa: TarefaDoAluno } & HomeTarefasProps) {
  const prazo = prazoDoAluno(tarefa.prazo);
  const { modulo_id: moduloId, aula_id: aulaId } = tarefa;
  const abrir = tarefa.tipo === 'aula' && moduloId && aulaId ? () => onOpenAula(moduloId, aulaId) : onOpenJogos;
  return (
    <li className={`hv-task${prazo.atrasada ? ' is-late' : ''}`}>
      <div className="hv-task-copy">
        <span className="hv-task-name">
          <strong data-ouvir="">{tarefa.titulo}</strong>
          {prazo.atrasada && <span className="hv-task-tag">Atrasada</span>}
        </span>
        <small className={prazo.perto ? 'is-soon' : undefined} data-ouvir="">{rotuloDoTipo(tarefa.tipo)} · {prazo.texto}</small>
        {tarefa.instrucao && <p className="hv-task-note" data-ouvir="">{tarefa.instrucao}</p>}
      </div>
      <AppButton variant="chunky" tone={prazo.atrasada || prazo.perto ? 'yellow' : 'ghost'} size="sm" className="hv-task-cta" aria-label={`${tarefa.tipo === 'aula' ? 'Abrir a aula' : 'Ir para os jogos'}: ${tarefa.titulo}`} onClick={abrir}>
        {tarefa.tipo === 'aula' ? 'Abrir aula' : 'Jogar'}
      </AppButton>
    </li>
  );
}

/** Tarefas que o professor passou para a turma; some quando não há nada pendente. */
export function HomeTarefas({ onOpenAula, onOpenJogos }: HomeTarefasProps) {
  const { user } = useCurrentUser();
  const cartaoRef = useRef<HTMLElement>(null);
  const { data } = useCachedQuery('minhas-tarefas', minhasTarefas, { staleTime: 60_000, refetchInterval: 300_000, enabled: user?.role === 'user' });
  const pendentes = data?.pendentes ?? [];
  if (!pendentes.length) return null;
  const feitas = resumoFeitas(data?.concluidas.length ?? 0);
  const extras = pendentes.length - VISIVEIS;
  return (
    <section ref={cartaoRef} className="hv-card hv-tasks" aria-labelledby="hv-tasks-title">
      <div className="hv-tasks-head">
        <div><p className="hv-eyebrow">Combinado com a turma</p><h2 id="hv-tasks-title" className="hv-display" data-ouvir="">Tarefas da turma</h2></div>
        <span className="hv-tasks-count">{pendentes.length === 1 ? '1 para fazer' : `${pendentes.length} para fazer`}</span>
        <OuvirButton alvo={cartaoRef} descricao="as tarefas da turma" />
      </div>
      <ul className="hv-tasks-list">
        {pendentes.slice(0, VISIVEIS).map((tarefa) => <TarefaItem key={tarefa.id} tarefa={tarefa} onOpenAula={onOpenAula} onOpenJogos={onOpenJogos} />)}
      </ul>
      {extras > 0 && <p className="hv-muted">E mais {extras === 1 ? '1 tarefa' : `${extras} tarefas`} depois destas.</p>}
      {feitas && <p className="hv-muted">{feitas}</p>}
    </section>
  );
}
