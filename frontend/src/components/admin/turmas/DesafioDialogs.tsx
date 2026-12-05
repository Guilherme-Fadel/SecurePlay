import { useId, useRef, useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { Modal } from '@/components/ui/modal';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { cancelarDesafio, criarDesafio, detalheDoDesafio, editarMetaDoDesafio, opcoesDeDesafio, type DesafioResumo } from '@/services/desafios';
import { erroDaMeta, resumoDoProgresso, rotuloDaSemana, rotuloDaSemanaOpcao, semanaPadrao, validarDesafio, type FormDesafio } from './desafioTurma';
import { mensagemDeErro, type EscopoTurmas } from './turmaUi';

interface DesafioDialogProps {
  escopo: EscopoTurmas;
  turmaId: number;
  desafio: DesafioResumo;
  onClose: () => void;
}

/** Novo desafio: jogo do arcade, semana (esta ou até 4 à frente) e meta de partidas da turma. */
export function NovoDesafioDialog({ escopo, turmaId, onClose, onCriado }: { escopo: EscopoTurmas; turmaId: number; onClose: () => void; onCriado: (desafio: DesafioResumo) => void }) {
  const ids = useId();
  const opcoes = useCachedQuery(adminQueryKey('classes', escopo.empresaId, { turmaId, desafioOpcoes: true }), () => opcoesDeDesafio(turmaId));
  const [form, setForm] = useState<FormDesafio | null>(null);
  const [tocado, setTocado] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const emAndamento = useRef(false);
  const dados = opcoes.data;
  // Valores iniciais só depois que as opções chegam: semana livre e meta sugerida.
  const atual: FormDesafio = form ?? { jogo: '', semana: dados ? semanaPadrao(dados.semanas) : '', meta: dados ? String(dados.meta_sugerida) : '' };
  const validacao = validarDesafio(atual, dados?.semanas ?? []);
  const mostrar = (campo: keyof typeof validacao.erros) => (tocado ? validacao.erros[campo] : undefined);
  const mudar = <K extends keyof FormDesafio>(campo: K, valor: FormDesafio[K]) => setForm({ ...atual, [campo]: valor });

  const salvar = async () => {
    setTocado(true);
    if (!validacao.payload || emAndamento.current) return;
    emAndamento.current = true;
    setSalvando(true);
    setErro(null);
    try {
      onCriado(await criarDesafio(turmaId, validacao.payload, escopo.empresaId));
    } catch (error) {
      setErro(mensagemDeErro(error, 'Não foi possível criar o desafio.'));
    } finally {
      emAndamento.current = false;
      setSalvando(false);
    }
  };

  return (
    <Modal open onClose={salvando ? () => undefined : onClose} title="Novo desafio da semana" maxWidth="520px">
      {opcoes.loading && !dados ? <LoadingIndicator label="Carregando jogos e semanas" />
        : !dados ? <p role="alert">Não foi possível carregar os jogos e as semanas. <AppButton variant="ghost" size="sm" onClick={opcoes.refetch}>Tentar novamente</AppButton></p>
        : <form className="turma-schedule-form" noValidate onSubmit={(event) => { event.preventDefault(); void salvar(); }}>
          <p>A turma soma as partidas concluídas do jogo de segunda a domingo. Cada aluno conta no máximo {dados.teto_por_aluno} partidas. Ao bater a meta, a turma ganha a medalha da semana. Não dá XP nem moedas.</p>
          {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
          <label className="admin-console-setting-field turma-aviso-field">
            <span>Jogo</span>
            <AppSelect value={atual.jogo} disabled={salvando} aria-invalid={!!mostrar('jogo')} aria-describedby={`${ids}-jogo`} onChange={(event) => mudar('jogo', event.target.value)}>
              <option value="">Escolha um jogo</option>
              {dados.jogos.map((jogo) => <option key={jogo.game_key} value={jogo.game_key}>{jogo.titulo}</option>)}
            </AppSelect>
            {mostrar('jogo') && <small id={`${ids}-jogo`} className="turma-aviso-erro">{mostrar('jogo')}</small>}
          </label>
          {dados.jogos.length === 0 && <p className="turma-hint">Nenhum jogo está liberado para esta escola.</p>}
          <label className="admin-console-setting-field turma-aviso-field">
            <span>Semana (segunda a domingo)</span>
            <AppSelect value={atual.semana} disabled={salvando} aria-invalid={!!mostrar('semana')} aria-describedby={`${ids}-semana`} onChange={(event) => mudar('semana', event.target.value)}>
              <option value="">Escolha a semana</option>
              {dados.semanas.map((semana, indice) => <option key={semana.semana_inicio} value={semana.semana_inicio} disabled={semana.ocupada}>{rotuloDaSemanaOpcao(semana, indice)}</option>)}
            </AppSelect>
            <small id={`${ids}-semana`} className={mostrar('semana') ? 'turma-aviso-erro' : undefined}>{mostrar('semana') ?? 'Nesta semana, contam as partidas a partir de agora.'}</small>
          </label>
          <label className="admin-console-setting-field turma-aviso-field" htmlFor={`${ids}-meta`}>
            <span>Meta da turma (partidas)</span>
            <AppInput id={`${ids}-meta`} inputMode="numeric" maxLength={3} value={atual.meta} disabled={salvando} aria-invalid={!!mostrar('meta')} aria-describedby={`${ids}-meta-ajuda`} onChange={(event) => mudar('meta', event.target.value)} />
            <small id={`${ids}-meta-ajuda`} className={mostrar('meta') ? 'turma-aviso-erro' : undefined}>{mostrar('meta') ?? `Sugestão: ${dados.meta_sugerida} (2 por aluno ativo; ${dados.alunos_ativos} ${dados.alunos_ativos === 1 ? 'aluno ativo' : 'alunos ativos'}).`}</small>
          </label>
          <div className="admin-console-setting-actions">
            <AppButton variant="ghost" type="button" disabled={salvando} onClick={onClose}>Cancelar</AppButton>
            <AppButton type="submit" disabled={salvando}>{salvando ? 'Criando…' : 'Criar desafio'}</AppButton>
          </div>
        </form>}
    </Modal>
  );
}

/** Meta só muda antes de a semana começar. */
export function EditarMetaDialog({ escopo, turmaId, desafio, onClose, onSalvo }: DesafioDialogProps & { onSalvo: (desafio: DesafioResumo) => void }) {
  const ids = useId();
  const [meta, setMeta] = useState(String(desafio.meta));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const erroMeta = erroDaMeta(meta);
  const salvar = async () => {
    if (erroMeta || salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      onSalvo(await editarMetaDoDesafio(turmaId, desafio.id, Number(meta), escopo.empresaId));
    } catch (error) {
      setErro(mensagemDeErro(error, 'Não foi possível salvar a meta.'));
      setSalvando(false);
    }
  };
  return (
    <Modal open onClose={salvando ? () => undefined : onClose} title="Alterar meta" maxWidth="440px">
      <form className="turma-schedule-form" noValidate onSubmit={(event) => { event.preventDefault(); void salvar(); }}>
        <p><strong>{desafio.jogo_nome}</strong> · semana {rotuloDaSemana(desafio.semana_inicio)}</p>
        {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
        <label className="admin-console-setting-field turma-aviso-field" htmlFor={`${ids}-meta`}>
          <span>Meta da turma (partidas)</span>
          <AppInput id={`${ids}-meta`} inputMode="numeric" maxLength={3} value={meta} disabled={salvando} aria-invalid={!!erroMeta} aria-describedby={`${ids}-meta-ajuda`} onChange={(event) => setMeta(event.target.value)} />
          {erroMeta && <small id={`${ids}-meta-ajuda`} className="turma-aviso-erro">{erroMeta}</small>}
        </label>
        <div className="admin-console-setting-actions">
          <AppButton variant="ghost" type="button" disabled={salvando} onClick={onClose}>Cancelar</AppButton>
          <AppButton type="submit" disabled={!!erroMeta || salvando}>{salvando ? 'Salvando…' : 'Salvar'}</AppButton>
        </div>
      </form>
    </Modal>
  );
}

/** Confirmação: o desafio some para os alunos e a semana fica livre para outro. */
export function CancelarDesafioDialog({ escopo, turmaId, desafio, onClose, onCancelado }: DesafioDialogProps & { onCancelado: (desafio: DesafioResumo) => void }) {
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const confirmar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      onCancelado(await cancelarDesafio(turmaId, desafio.id, escopo.empresaId));
    } catch (error) {
      setErro(mensagemDeErro(error, 'Não foi possível cancelar o desafio.'));
      setSalvando(false);
    }
  };
  return (
    <Modal open onClose={salvando ? () => undefined : onClose} title="Cancelar desafio?" maxWidth="440px">
      {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
      <p><strong>{desafio.jogo_nome}</strong> (semana {rotuloDaSemana(desafio.semana_inicio)}) deixa de aparecer para os alunos. A semana fica livre para um novo desafio.</p>
      <div className="admin-console-setting-actions">
        <AppButton variant="ghost" disabled={salvando} onClick={onClose}>Voltar</AppButton>
        <AppButton disabled={salvando} onClick={() => void confirmar()}>{salvando ? 'Cancelando…' : 'Cancelar desafio'}</AppButton>
      </div>
    </Modal>
  );
}

/** Progresso e quem mais jogou. Gestão vê o nome real (e o apelido). */
export function DetalheDesafioDialog({ escopo, turmaId, desafio, onClose }: DesafioDialogProps) {
  const query = useCachedQuery(adminQueryKey('classes', escopo.empresaId, { turmaId, desafioDetalhe: desafio.id }), () => detalheDoDesafio(turmaId, desafio.id));
  const dados = query.data;
  const atual = dados?.desafio ?? desafio;
  return (
    <Modal open onClose={onClose} title={atual.jogo_nome} maxWidth="560px">
      <div className="turma-tarefa-detalhe">
        <p className="turma-hint">Semana {rotuloDaSemana(atual.semana_inicio)} · meta de {atual.meta} partidas · cada aluno conta até 5</p>
        <div className="turma-tarefa-progresso">
          <div className="turma-painel-barra" role="img" aria-label={`${atual.progresso.total} de ${atual.meta} partidas`}><span style={{ width: `${atual.progresso.percentual}%` }} /></div>
          <small>{resumoDoProgresso(atual.progresso)}</small>
        </div>
        {query.loading && !dados ? <LoadingIndicator label="Carregando partidas" />
          : !dados ? <p role="alert">Não foi possível carregar as partidas. <AppButton variant="ghost" size="sm" onClick={query.refetch}>Tentar novamente</AppButton></p>
          : dados.contribuicoes.length === 0 ? <p className="turma-vazio">Ninguém jogou ainda neste desafio.</p>
          : <>
            <h3 className="turma-desafio-subtitulo">Quem mais jogou</h3>
            <ol className="turma-painel-lista turma-tarefa-alunos">
              {dados.contribuicoes.map((aluno) => <li key={aluno.id}>
                <strong>{aluno.nickname ? `${aluno.name} (${aluno.nickname})` : aluno.name}</strong>
                <span className="turma-painel-num">{aluno.partidas} {aluno.partidas === 1 ? 'partida' : 'partidas'}</span>
                {aluno.partidas > aluno.contam && <small>Contam {aluno.contam} para a turma</small>}
              </li>)}
            </ol>
          </>}
      </div>
    </Modal>
  );
}
