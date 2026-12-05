import { useId, useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { Modal } from '@/components/ui/modal';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { brasiliaLocalToIso, formatarAbertura, isoToBrasiliaLocal } from '@/lib/brasiliaTime';
import { acompanhamentoTarefa, cancelarTarefa, editarTarefa, type TarefaResumo } from '@/services/tarefas';
import { TAREFA_INSTRUCAO_MAX, TAREFA_PRAZO_MAX_DIAS, feitas, rotuloStatusNaTurma } from './tarefaTurma';
import { mensagemDeErro, type EscopoTurmas } from './turmaUi';

const DIA_MS = 24 * 60 * 60 * 1000;

interface TarefaDialogProps {
  escopo: EscopoTurmas;
  turmaId: number;
  tarefa: TarefaResumo;
  onClose: () => void;
}

/** Alterar prazo e instrução; título, alvo e início ficam como criados. */
export function EditarTarefaDialog({ escopo, turmaId, tarefa, onClose, onSalva }: TarefaDialogProps & { onSalva: (tarefa: TarefaResumo) => void }) {
  const ids = useId();
  const [prazo, setPrazo] = useState(isoToBrasiliaLocal(tarefa.prazo));
  const [instrucao, setInstrucao] = useState(tarefa.instrucao ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const agora = Date.now();
  const prazoMs = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(prazo) ? new Date(brasiliaLocalToIso(prazo)).getTime() : NaN;
  const erroPrazo = Number.isNaN(prazoMs) ? 'Escolha a data e a hora do prazo.'
    : prazoMs <= Math.max(agora, new Date(tarefa.comeca_em).getTime()) ? 'O prazo precisa ser no futuro e depois do início.'
    : prazoMs > agora + TAREFA_PRAZO_MAX_DIAS * DIA_MS ? `O prazo pode ser de no máximo ${TAREFA_PRAZO_MAX_DIAS} dias.`
    : null;
  const salvar = async () => {
    if (erroPrazo || salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      onSalva(await editarTarefa(turmaId, tarefa.id, { prazo: brasiliaLocalToIso(prazo), instrucao: instrucao.trim() }, escopo.empresaId));
    } catch (error) {
      setErro(mensagemDeErro(error, 'Não foi possível salvar a tarefa.'));
      setSalvando(false);
    }
  };
  return (
    <Modal open onClose={salvando ? () => undefined : onClose} title="Editar tarefa" maxWidth="480px">
      <form className="turma-schedule-form" noValidate onSubmit={(event) => { event.preventDefault(); void salvar(); }}>
        <p><strong>{tarefa.titulo}</strong></p>
        {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
        <label className="admin-console-setting-field turma-aviso-field" htmlFor={`${ids}-prazo`}>
          <span>Prazo (horário de Brasília)</span>
          <input id={`${ids}-prazo`} className="app-text-input turma-datetime" type="datetime-local" required value={prazo} disabled={salvando} aria-invalid={!!erroPrazo} aria-describedby={`${ids}-prazo-ajuda`} onChange={(event) => setPrazo(event.target.value)} />
          {erroPrazo && <small id={`${ids}-prazo-ajuda`} className="turma-aviso-erro">{erroPrazo}</small>}
        </label>
        <label className="admin-console-setting-field turma-aviso-field" htmlFor={`${ids}-instrucao`}>
          <span>Instrução (opcional)</span>
          <textarea id={`${ids}-instrucao`} className="app-text-input turma-aviso-texto" rows={3} value={instrucao} maxLength={TAREFA_INSTRUCAO_MAX} disabled={salvando} onChange={(event) => setInstrucao(event.target.value)} />
          <small>{instrucao.length}/{TAREFA_INSTRUCAO_MAX}</small>
        </label>
        <div className="admin-console-setting-actions">
          <AppButton variant="ghost" type="button" disabled={salvando} onClick={onClose}>Cancelar</AppButton>
          <AppButton type="submit" disabled={!!erroPrazo || salvando}>{salvando ? 'Salvando…' : 'Salvar'}</AppButton>
        </div>
      </form>
    </Modal>
  );
}

/** Confirmação: a tarefa some para os alunos e fica em "Canceladas". */
export function CancelarTarefaDialog({ escopo, turmaId, tarefa, onClose, onCancelada }: TarefaDialogProps & { onCancelada: (tarefa: TarefaResumo) => void }) {
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const confirmar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      onCancelada(await cancelarTarefa(turmaId, tarefa.id, escopo.empresaId));
    } catch (error) {
      setErro(mensagemDeErro(error, 'Não foi possível cancelar a tarefa.'));
      setSalvando(false);
    }
  };
  return (
    <Modal open onClose={salvando ? () => undefined : onClose} title="Cancelar tarefa?" maxWidth="440px">
      {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
      <p><strong>{tarefa.titulo}</strong> deixa de aparecer para os alunos. O que eles já fizeram continua valendo.</p>
      <div className="admin-console-setting-actions">
        <AppButton variant="ghost" disabled={salvando} onClick={onClose}>Voltar</AppButton>
        <AppButton disabled={salvando} onClick={() => void confirmar()}>{salvando ? 'Cancelando…' : 'Cancelar tarefa'}</AppButton>
      </div>
    </Modal>
  );
}

function dataHora(iso: string | null) {
  return iso ? formatarAbertura(iso) : '—';
}

/** Quem fez no prazo, com atraso ou ainda não fez. Gestão vê o nome real (e o apelido). */
export function AcompanhamentoTarefaDialog({ escopo, turmaId, tarefa, onClose }: TarefaDialogProps) {
  const query = useCachedQuery(adminQueryKey('classes', escopo.empresaId, { turmaId, tarefaAcompanhamento: tarefa.id }), () => acompanhamentoTarefa(turmaId, tarefa.id));
  const dados = query.data;
  const contagem = dados?.tarefa.contagem ?? tarefa.contagem;
  return (
    <Modal open onClose={onClose} title={tarefa.titulo} maxWidth="640px">
      <div className="turma-tarefa-detalhe">
        <p className="turma-hint">{tarefa.tipo === 'aula' ? 'Aula' : 'Jogo'}: {tarefa.alvo_nome} · prazo {formatarAbertura(tarefa.prazo)}</p>
        {tarefa.instrucao && <p className="turma-tarefa-instrucao">{tarefa.instrucao}</p>}
        <dl className="turma-painel-totais">
          <div><dt>Fizeram no prazo</dt><dd>{contagem.no_prazo}</dd></div>
          <div><dt>Fizeram com atraso</dt><dd>{contagem.atrasadas}</dd></div>
          <div><dt>Ainda não fizeram</dt><dd>{contagem.pendentes}</dd></div>
          <div><dt>Alunos ativos</dt><dd>{feitas(contagem)}/{contagem.total_alunos}</dd></div>
        </dl>
        {query.loading && !dados ? <LoadingIndicator label="Carregando alunos" />
          : !dados ? <p role="alert">Não foi possível carregar os alunos. <AppButton variant="ghost" size="sm" onClick={query.refetch}>Tentar novamente</AppButton></p>
          : dados.alunos.length === 0 ? <p className="turma-vazio">Nenhum aluno ativo nesta turma.</p>
          : <ul className="turma-painel-lista turma-tarefa-alunos">
            {dados.alunos.map((aluno) => <li key={aluno.id}>
              <strong>{aluno.nickname ? `${aluno.name} (${aluno.nickname})` : aluno.name}</strong>
              <span className={`turma-status turma-tarefa-status is-${aluno.status}`}>{rotuloStatusNaTurma(aluno.status)}</span>
              {aluno.feita_em && <small>Feita em {dataHora(aluno.feita_em)}</small>}
            </li>)}
          </ul>}
      </div>
    </Modal>
  );
}
