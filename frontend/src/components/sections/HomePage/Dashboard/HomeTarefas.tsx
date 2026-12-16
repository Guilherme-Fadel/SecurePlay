import { AppButton } from '@/components/ui/buttons/AppButton';
import type { TarefaDoAluno } from '@/services/tarefas';
import { prazoDoAluno, rotuloDoTipo } from './homeTarefasModel';

export interface AbrirTarefa {
  onOpenAula: (moduloId: number, aulaId: number) => void;
  onOpenJogos: () => void;
}

/** Abre a aula da tarefa; tarefa de jogo (ou aula sem alvo) leva aos jogos. */
export function abrirTarefa(tarefa: TarefaDoAluno, { onOpenAula, onOpenJogos }: AbrirTarefa) {
  const { modulo_id: moduloId, aula_id: aulaId } = tarefa;
  if (tarefa.tipo === 'aula' && moduloId && aulaId) onOpenAula(moduloId, aulaId);
  else onOpenJogos();
}

export function rotuloDoBotao(tarefa: TarefaDoAluno): string {
  return tarefa.tipo === 'aula' ? 'Abrir aula' : 'Jogar';
}

/** Uma tarefa da turma na lista (janela "Tarefas da turma" e aviso de novidades). */
export function TarefaItem({ tarefa, onAbrir }: { tarefa: TarefaDoAluno; onAbrir: () => void }) {
  const prazo = prazoDoAluno(tarefa.prazo);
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
      <AppButton variant="chunky" tone={prazo.atrasada || prazo.perto ? 'yellow' : 'ghost'} size="sm" className="hv-task-cta" aria-label={`${tarefa.tipo === 'aula' ? 'Abrir a aula' : 'Ir para os jogos'}: ${tarefa.titulo}`} onClick={onAbrir}>
        {rotuloDoBotao(tarefa)}
      </AppButton>
    </li>
  );
}
