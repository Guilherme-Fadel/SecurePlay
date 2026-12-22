import { useId, useRef, useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { Modal } from '@/components/ui/modal';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { formatarAbertura } from '@/lib/brasiliaTime';
import { criarTarefa, opcoesDeTarefa, type TarefaResumo } from '@/services/tarefas';
import { TAREFA_INSTRUCAO_MAX, TAREFA_TITULO_MAX, prazoPadrao, validarTarefa, type FormTarefa } from './tarefaTurma';
import { mensagemDeErro, type EscopoTurmas } from './turmaUi';

interface NovaTarefaDialogProps {
  escopo: EscopoTurmas;
  turmaId: number;
  onClose: () => void;
  onCriada: (tarefa: TarefaResumo) => void;
}

function rotuloDaAula(aula: { titulo: string; estado: string; abre_em: string | null }) {
  if (aula.estado === 'fechada') return `${aula.titulo} (fechada)`;
  if (aula.estado === 'agendada' && aula.abre_em) return `${aula.titulo} (abre ${formatarAbertura(aula.abre_em)})`;
  return aula.titulo;
}

/** Nova tarefa: aula da jornada ou jogo do arcade, com prazo no horário de Brasília. */
export function NovaTarefaDialog({ escopo, turmaId, onClose, onCriada }: NovaTarefaDialogProps) {
  const ids = useId();
  const opcoes = useCachedQuery(adminQueryKey('classes', escopo.empresaId, { turmaId, tarefaOpcoes: true }), () => opcoesDeTarefa(turmaId));
  const [form, setForm] = useState<FormTarefa>({ tipo: 'aula', alvo: '', titulo: '', instrucao: '', inicio: 'agora', comecaLocal: '', prazoLocal: prazoPadrao() });
  const [tocado, setTocado] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const emAndamento = useRef(false);
  const aulas = opcoes.data?.aulas ?? [];
  const jogos = opcoes.data?.jogos ?? [];
  const validacao = validarTarefa(form, aulas);
  const mostrar = (campo: keyof typeof validacao.erros) => (tocado ? validacao.erros[campo] : undefined);
  const mudar = <K extends keyof FormTarefa>(campo: K, valor: FormTarefa[K]) => setForm((atual) => ({ ...atual, [campo]: valor }));

  const salvar = async () => {
    setTocado(true);
    if (!validacao.payload || emAndamento.current) return;
    emAndamento.current = true;
    setSalvando(true);
    setErro(null);
    try {
      onCriada(await criarTarefa(turmaId, validacao.payload, escopo.empresaId));
    } catch (error) {
      setErro(mensagemDeErro(error, 'Não foi possível criar a tarefa.'));
    } finally {
      emAndamento.current = false;
      setSalvando(false);
    }
  };

  const ajuda = (campo: keyof typeof validacao.erros, id: string, extra?: string) => {
    const texto = mostrar(campo);
    return (texto || extra) ? <small id={id} className={texto ? 'turma-aviso-erro' : undefined}>{texto ? `${texto} ` : ''}{extra ?? ''}</small> : null;
  };

  return (
    <Modal open onClose={salvando ? () => undefined : onClose} title="Nova tarefa" maxWidth="520px">
      {opcoes.loading && !opcoes.data ? <LoadingIndicator label="Carregando aulas e jogos" />
        : !opcoes.data ? <p role="alert">Não foi possível carregar as aulas e os jogos. <AppButton variant="ghost" size="sm" onClick={opcoes.refetch}>Tentar novamente</AppButton></p>
        : <form className="turma-schedule-form" noValidate onSubmit={(event) => { event.preventDefault(); void salvar(); }}>
          <p>Os alunos ativos da turma recebem um aviso no sino quando a tarefa começa e um lembrete um dia antes do prazo. Atraso só fica registrado: não tira XP nem bloqueia nada.</p>
          {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
          <label className="admin-console-setting-field turma-aviso-field">
            <span>Tipo</span>
            <AppSelect value={form.tipo} disabled={salvando} onChange={(event) => setForm((atual) => ({ ...atual, tipo: event.target.value as FormTarefa['tipo'], alvo: '' }))}>
              <option value="aula">Aula da jornada</option>
              <option value="jogo">Jogo</option>
            </AppSelect>
          </label>
          <label className="admin-console-setting-field turma-aviso-field">
            <span>{form.tipo === 'aula' ? 'Aula' : 'Jogo'}</span>
            <AppSelect value={form.alvo} disabled={salvando} aria-invalid={!!mostrar('alvo')} aria-describedby={`${ids}-alvo`} onChange={(event) => mudar('alvo', event.target.value)}>
              <option value="">{form.tipo === 'aula' ? 'Escolha uma aula' : 'Escolha um jogo'}</option>
              {form.tipo === 'aula'
                ? aulas.map((aula) => <option key={aula.aula_id} value={String(aula.aula_id)}>{`${aula.modulo_titulo} · ${rotuloDaAula(aula)}`}</option>)
                : jogos.map((jogo) => <option key={jogo.game_key} value={jogo.game_key}>{jogo.titulo}</option>)}
            </AppSelect>
            {ajuda('alvo', `${ids}-alvo`, form.tipo === 'jogo' ? 'Conta quando o aluno termina uma partida depois que a tarefa começa.' : undefined)}
          </label>
          {form.tipo === 'aula' && aulas.length === 0 && <p className="turma-hint">A jornada da turma ainda não tem aulas. Monte a jornada antes.</p>}
          {form.tipo === 'jogo' && jogos.length === 0 && <p className="turma-hint">Nenhum jogo está liberado para esta escola.</p>}
          <label className="admin-console-setting-field turma-aviso-field" htmlFor={`${ids}-titulo`}>
            <span>Título (opcional)</span>
            <AppInput id={`${ids}-titulo`} value={form.titulo} maxLength={TAREFA_TITULO_MAX} disabled={salvando} placeholder="Sem título, usa o nome da aula ou do jogo" aria-invalid={!!mostrar('titulo')} aria-describedby={`${ids}-titulo-ajuda`} onChange={(event) => mudar('titulo', event.target.value)} />
            {ajuda('titulo', `${ids}-titulo-ajuda`)}
          </label>
          <label className="admin-console-setting-field turma-aviso-field" htmlFor={`${ids}-instrucao`}>
            <span>Instrução (opcional)</span>
            <textarea id={`${ids}-instrucao`} className="app-text-input turma-aviso-texto" rows={3} value={form.instrucao} maxLength={TAREFA_INSTRUCAO_MAX} disabled={salvando} aria-invalid={!!mostrar('instrucao')} aria-describedby={`${ids}-instrucao-ajuda`} onChange={(event) => mudar('instrucao', event.target.value)} />
            <small id={`${ids}-instrucao-ajuda`} className={mostrar('instrucao') ? 'turma-aviso-erro' : undefined}>{mostrar('instrucao') ? `${mostrar('instrucao')} ` : ''}{form.instrucao.length}/{TAREFA_INSTRUCAO_MAX}</small>
          </label>
          <label className="admin-console-setting-field turma-aviso-field">
            <span>Começa</span>
            <AppSelect value={form.inicio} disabled={salvando} onChange={(event) => mudar('inicio', event.target.value as FormTarefa['inicio'])}>
              <option value="agora">Agora</option>
              <option value="agendar">Em data e hora marcadas</option>
            </AppSelect>
          </label>
          {form.inicio === 'agendar' && <label className="admin-console-setting-field turma-aviso-field" htmlFor={`${ids}-comeca`}>
            <span>Início (horário de Brasília)</span>
            <input id={`${ids}-comeca`} className="app-text-input turma-datetime" type="datetime-local" value={form.comecaLocal} disabled={salvando} aria-invalid={!!mostrar('comeca')} aria-describedby={`${ids}-comeca-ajuda`} onChange={(event) => mudar('comecaLocal', event.target.value)} />
            {ajuda('comeca', `${ids}-comeca-ajuda`)}
          </label>}
          <label className="admin-console-setting-field turma-aviso-field" htmlFor={`${ids}-prazo`}>
            <span>Prazo (horário de Brasília)</span>
            <input id={`${ids}-prazo`} className="app-text-input turma-datetime" type="datetime-local" required value={form.prazoLocal} disabled={salvando} aria-invalid={!!mostrar('prazo')} aria-describedby={`${ids}-prazo-ajuda`} onChange={(event) => mudar('prazoLocal', event.target.value)} />
            {ajuda('prazo', `${ids}-prazo-ajuda`)}
          </label>
          <div className="admin-console-setting-actions">
            <AppButton variant="ghost" type="button" disabled={salvando} onClick={onClose}>Cancelar</AppButton>
            <AppButton type="submit" disabled={salvando}>{salvando ? 'Criando…' : 'Criar tarefa'}</AppButton>
          </div>
        </form>}
    </Modal>
  );
}
