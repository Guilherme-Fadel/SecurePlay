import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Reorder, useDragControls } from 'framer-motion';
import { AlertCircle, CalendarClock, Check, ChevronDown, GripVertical, Lock, Pencil, Unlock, X } from 'lucide-react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { Modal } from '@/components/ui/modal';
import { formatarAbertura } from '@/lib/brasiliaTime';
import {
  cancelarAberturaAula,
  definirAberturaAula,
  obterJornada,
  salvarModulosJornada,
  type JornadaEdicao,
} from '@/services/turmas';
import { AberturaAulaDialog } from './AberturaAulaDialog';
import { resultadoDoConflito } from './jornadaConflito';
import { mensagemDeErro, statusDoErro } from './turmaUi';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { usePlanosDaJornada } from '@/components/admin/planos/usePlanosDaJornada';

type Modulo = JornadaEdicao['modulos'][number];
type Aula = Modulo['aulas'][number];

interface TurmaJornadaTabProps {
  /** Suporte da plataforma: vê a jornada sem editar. */
  somenteLeitura?: boolean;
  turmaId: number;
  /** Escola escolhida pela plataforma; ausente para admin e professor (escola da sessão). */
  empresaId?: number;
  jornada: JornadaEdicao;
  onAtualizada: (jornada: JornadaEdicao) => void;
}

function rotuloEstado(aula: Aula): string {
  if (aula.estado === 'aberta' && aula.abre_em) return `Aberta desde ${formatarAbertura(aula.abre_em)}`;
  if (aula.estado === 'agendada' && aula.abre_em) return `Agendada para ${formatarAbertura(aula.abre_em)}`;
  return 'Fechada';
}

/** Aulas anteriores ainda não abertas que "Abrir agora" também abre (mesma regra do backend). */
function anterioresFechadas(jornada: JornadaEdicao, aulaId: number): Aula[] {
  const ordem = jornada.modulos.flatMap((modulo) => modulo.aulas);
  const indice = ordem.findIndex((aula) => aula.aula_id === aulaId);
  return ordem.slice(0, Math.max(0, indice)).filter((aula) => aula.estado !== 'aberta');
}

/** O que "Abrir agora" vai abrir: uma aula ou, com `modulo`, o módulo inteiro (até a última aula dele). */
interface AlvoAbertura {
  aula: Aula;
  modulo?: Modulo;
}

interface AbrirDialogProps {
  jornada: JornadaEdicao;
  alvo: AlvoAbertura | null;
  ocupado: boolean;
  onConfirmar: (alvo: AlvoAbertura) => void;
  onClose: () => void;
}

/** Confirmação de abertura; lista também o que abre em cascata por vir antes na jornada. */
function AbrirDialog({ jornada, alvo, ocupado, onConfirmar, onClose }: AbrirDialogProps) {
  const modulo = alvo?.modulo;
  const doModulo = new Set(modulo?.aulas.map((aula) => aula.aula_id));
  const cascata = alvo ? anterioresFechadas(jornada, alvo.aula.aula_id).filter((aula) => !doModulo.has(aula.aula_id)) : [];
  const fechadasDoModulo = modulo ? modulo.aulas.filter((aula) => aula.estado !== 'aberta') : [];
  return (
    <Modal open={alvo !== null} onClose={onClose} title={modulo ? 'Abrir módulo agora?' : 'Abrir aula agora?'} maxWidth="460px">
      {modulo
        ? <p>{fechadasDoModulo.length === 1 ? 'Abre agora 1 aula' : `Abrem agora ${fechadasDoModulo.length} aulas`} de <strong>{modulo.titulo}</strong>. Depois de abertas, as aulas não fecham mais.</p>
        : <p>Depois de aberta, a aula não fecha mais.</p>}
      {cascata.length > 0 && <p>{modulo ? 'Também abrem agora, de módulos anteriores' : 'Também abrem agora'}: {cascata.map((aula) => aula.titulo).join(', ')}.</p>}
      <div className="admin-console-setting-actions">
        <AppButton variant="ghost" onClick={onClose}>Cancelar</AppButton>
        <AppButton disabled={ocupado} onClick={() => { if (alvo) onConfirmar(alvo); }}>{modulo ? 'Abrir módulo' : 'Abrir agora'}</AppButton>
      </div>
    </Modal>
  );
}

interface ModuloArrastavelProps {
  modulo: Modulo;
  posicao: number;
  total: number;
  onMover: (passo: -1 | 1) => void;
}

/** Módulo no modo edição: arrasta pela alça (ou setas do teclado com a alça em foco). */
function ModuloArrastavel({ modulo, posicao, total, onMover }: ModuloArrastavelProps) {
  const controles = useDragControls();
  const teclado = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowUp' && posicao > 1) { event.preventDefault(); onMover(-1); }
    if (event.key === 'ArrowDown' && posicao < total) { event.preventDefault(); onMover(1); }
  };
  return (
    <Reorder.Item
      value={modulo}
      as="li"
      className="turma-modulo is-editando"
      dragListener={false}
      dragControls={controles}
      whileDrag={{ scale: 1.02, boxShadow: '0 10px 24px rgba(0, 0, 0, .18)', zIndex: 2 }}
    >
      <div className="turma-modulo-header">
        <button
          type="button"
          className="turma-modulo-alca"
          aria-label={`Arrastar ${modulo.titulo} (posição ${posicao} de ${total}). Use as setas para mover.`}
          title="Arraste para reordenar"
          onPointerDown={(event: PointerEvent<HTMLButtonElement>) => { event.preventDefault(); controles.start(event); }}
          onKeyDown={teclado}
        >
          <GripVertical size={18} aria-hidden="true" />
        </button>
        <span className="turma-modulo-pos" aria-hidden="true">{posicao}</span>
        <h3>{modulo.titulo}</h3>
        <span className="turma-modulo-contagem">{modulo.aulas.length} {modulo.aulas.length === 1 ? 'aula' : 'aulas'}</span>
      </div>
    </Reorder.Item>
  );
}

interface OrdemToolbarProps {
  editando: boolean;
  ocupado: boolean;
  onEditar: () => void;
  onCancelar: () => void;
  onSalvar: () => void;
}

/** Lápis que liga o modo edição da sequência; no modo edição, salvar ou cancelar. */
function OrdemToolbar({ editando, ocupado, onEditar, onCancelar, onSalvar }: OrdemToolbarProps) {
  return (
    <div className="turma-modulos-toolbar">
      {editando ? <>
        <p className="turma-hint">Arraste os módulos pela alça para mudar a sequência.</p>
        <AppButton variant="ghost" size="sm" disabled={ocupado} onClick={onCancelar}><X size={15} aria-hidden="true" />Cancelar</AppButton>
        <AppButton size="sm" disabled={ocupado} onClick={onSalvar}><Check size={15} aria-hidden="true" />Salvar ordem</AppButton>
      </> : <AppButton variant="ghost" size="sm" disabled={ocupado} onClick={onEditar} title="Editar ordem dos módulos"><Pencil size={15} aria-hidden="true" />Editar ordem</AppButton>}
    </div>
  );
}

interface ModuloCardProps {
  modulo: Modulo;
  aberto: boolean;
  onAlternar: () => void;
  acoes?: ReactNode;
  children: ReactNode;
}

/** Módulo recolhível: começa fechado e expande ao clicar no cabeçalho. */
function ModuloCard({ modulo, aberto, onAlternar, acoes, children }: ModuloCardProps) {
  const abertas = modulo.aulas.filter((aula) => aula.estado === 'aberta').length;
  const idAulas = `turma-modulo-aulas-${modulo.modulo_id}`;
  return (
    <li className={`turma-modulo${aberto ? ' is-aberto' : ''}`}>
      <header className="turma-modulo-header">
        <button type="button" className="turma-modulo-toggle" aria-expanded={aberto} aria-controls={idAulas} onClick={onAlternar}>
          <ChevronDown size={16} className="turma-modulo-chevron" aria-hidden="true" />
          <span className="turma-modulo-pos" aria-hidden="true">{modulo.posicao}</span>
          <h3>{modulo.titulo}</h3>
          <span className="turma-modulo-contagem">{abertas}/{modulo.aulas.length} {modulo.aulas.length === 1 ? 'aula aberta' : 'aulas abertas'}</span>
        </button>
        {acoes}
      </header>
      {aberto && <div id={idAulas} className="turma-modulo-corpo">{children}</div>}
    </li>
  );
}

/** Estado de tela dos módulos: quais estão expandidos e o rascunho da ordem no modo edição. */
function useModulosUi() {
  const [expandidos, setExpandidos] = useState<Set<number>>(() => new Set());
  const [rascunho, setRascunho] = useState<Modulo[] | null>(null);
  const alternar = (moduloId: number) => setExpandidos((atual) => {
    const proximo = new Set(atual);
    if (proximo.has(moduloId)) proximo.delete(moduloId);
    else proximo.add(moduloId);
    return proximo;
  });
  const moverRascunho = (indice: number, passo: -1 | 1) => setRascunho((atual) => {
    if (!atual) return atual;
    const proximo = [...atual];
    [proximo[indice], proximo[indice + passo]] = [proximo[indice + passo], proximo[indice]];
    return proximo;
  });
  return { expandidos, alternar, rascunho, setRascunho, moverRascunho };
}

/** Jornada da turma: ordem dos módulos e abertura de cada aula (agora ou agendada). */
export function TurmaJornadaTab({ turmaId, empresaId, jornada, somenteLeitura = false, onAtualizada }: TurmaJornadaTabProps) {
  const turmaAtiva = jornada.turma.ativa;
  // `ativa` decide os controles de edição; o aviso de turma arquivada usa `turmaAtiva`.
  const ativa = turmaAtiva && !somenteLeitura;
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<{ alvo: string; mensagem: string } | null>(null);
  const [abrir, setAbrir] = useState<AlvoAbertura | null>(null);
  const [agendar, setAgendar] = useState<Aula | null>(null);
  const [erroAgenda, setErroAgenda] = useState<string | null>(null);
  const [adicionar, setAdicionar] = useState('');
  const { expandidos, alternar, rascunho, setRascunho, moverRascunho } = useModulosUi();
  const plano = usePlanosDaJornada(turmaId);

  const executar = async (alvo: string, acao: () => Promise<JornadaEdicao>, sucesso: string) => {
    setOcupado(true);
    setErro(null);
    setAviso(null);
    try {
      onAtualizada(await acao());
      setAviso(sucesso);
      return true;
    } catch (error) {
      setErro({ alvo, mensagem: mensagemDeErro(error, 'Não foi possível salvar a jornada.') });
      return false;
    } finally {
      setOcupado(false);
    }
  };

  const salvarOrdem = (ids: number[], alvo: string, sucesso: string) =>
    void executar(alvo, () => salvarModulosJornada(turmaId, ids, empresaId), sucesso);
  const ids = jornada.modulos.map((modulo) => modulo.modulo_id);
  const iniciarEdicao = () => { setErro(null); setAviso(null); setRascunho(jornada.modulos); };
  const salvarRascunho = async () => {
    if (!rascunho) return;
    const novos = rascunho.map((modulo) => modulo.modulo_id);
    if (novos.every((id, i) => id === ids[i])) { setRascunho(null); return; }
    if (await executar('geral', () => salvarModulosJornada(turmaId, novos, empresaId), 'Ordem dos módulos salva.')) setRascunho(null);
  };

  const abrirAgora = async ({ aula, modulo }: AlvoAbertura) => {
    setAbrir(null);
    setOcupado(true);
    setErro(null);
    setAviso(null);
    try {
      const resultado = await definirAberturaAula(turmaId, aula.aula_id, { modo: 'agora' }, empresaId);
      onAtualizada(resultado);
      const total = resultado.abertasEmCascata.length;
      if (modulo) setAviso(`${modulo.titulo} aberto para a turma${total > 1 ? ` (${total} aulas abertas)` : ''}.`);
      else setAviso(total > 1 ? `${total} aulas abertas para a turma.` : `${aula.titulo} aberta para a turma.`);
    } catch (error) {
      const alvo = modulo ? `modulo-${modulo.modulo_id}` : `aula-${aula.aula_id}`;
      const mensagem = mensagemDeErro(error, 'Não foi possível abrir a aula.');
      if (statusDoErro(error) !== 409) setErro({ alvo, mensagem });
      else {
        // Clique duplo ou outro professor abriu antes: recarrega; só a aula aberta vira aviso.
        try {
          const atual = await obterJornada(turmaId);
          onAtualizada(atual);
          const resultado = resultadoDoConflito(atual, aula.aula_id, aula.titulo, mensagem);
          if ('aviso' in resultado) setAviso(resultado.aviso);
          else setErro({ alvo, mensagem: resultado.erro });
        } catch {
          setErro({ alvo, mensagem });
        }
      }
    } finally {
      setOcupado(false);
    }
  };

  const confirmarAgenda = async (abreEm: string) => {
    if (!agendar) return;
    setOcupado(true);
    setErroAgenda(null);
    setAviso(null);
    try {
      onAtualizada(await definirAberturaAula(turmaId, agendar.aula_id, { modo: 'agendar', abre_em: abreEm }, empresaId));
      setAviso(`${agendar.titulo} agendada para ${formatarAbertura(abreEm)}.`);
      setAgendar(null);
    } catch (error) {
      setErroAgenda(mensagemDeErro(error, 'Não foi possível agendar a aula.'));
    } finally {
      setOcupado(false);
    }
  };

  const erroDe = (alvo: string) => erro?.alvo === alvo && <p className="turma-item-error" role="alert"><AlertCircle size={14} aria-hidden="true" />{erro.mensagem}</p>;

  return (
    <section className="turma-jornada" aria-label="Jornada da turma">
      <div className="turma-resumo">
        <p><strong>{jornada.resumo.aulasAbertas}</strong> {jornada.resumo.aulasAbertas === 1 ? 'aula aberta' : 'aulas abertas'}</p>
        <p>{jornada.resumo.proximaAbertura ? <>Próxima abertura: <strong>{jornada.resumo.proximaAbertura.titulo}</strong> · {formatarAbertura(jornada.resumo.proximaAbertura.abre_em)}</> : 'Nenhuma aula agendada.'}</p>
        {jornada.resumo.aulasAbertas === 0 && <p className="turma-alerta">Nenhuma aula aberta — os alunos só podem jogar.</p>}
      </div>
      {!turmaAtiva && <p className="turma-alerta" role="status">Turma arquivada: a jornada está congelada.</p>}
      {aviso && <AdminFeedback>{aviso}</AdminFeedback>}
      {erroDe('geral')}
      {!jornada.modulos.length && <p className="turma-vazio">A jornada está sem módulos. Adicione módulos do catálogo abaixo.</p>}
      {ativa && jornada.modulos.length > 1 && <OrdemToolbar editando={rascunho !== null} ocupado={ocupado} onEditar={iniciarEdicao} onCancelar={() => setRascunho(null)} onSalvar={() => void salvarRascunho()} />}
      {rascunho ? (
        <Reorder.Group as="ol" axis="y" values={rascunho} onReorder={setRascunho} className="turma-modulos" aria-label="Ordem dos módulos (modo edição)">
          {rascunho.map((modulo, indice) => (
            <ModuloArrastavel key={modulo.modulo_id} modulo={modulo} posicao={indice + 1} total={rascunho.length} onMover={(passo) => moverRascunho(indice, passo)} />
          ))}
        </Reorder.Group>
      ) : <ol className="turma-modulos">
        {jornada.modulos.map((modulo) => (
          <ModuloCard
            key={modulo.modulo_id}
            modulo={modulo}
            aberto={expandidos.has(modulo.modulo_id)}
            onAlternar={() => alternar(modulo.modulo_id)}
            acoes={(ativa || plano.temNoModulo(modulo.modulo_id)) && <div className="turma-modulo-acoes">{plano.botoesDoModulo(modulo)}{ativa && <>
              {modulo.aulas.some((aula) => aula.estado !== 'aberta') && <AppButton variant="ghost" size="sm" className="turma-modulo-abrir" aria-label={`Abrir o módulo ${modulo.titulo} inteiro`} title="Abrir todas as aulas do módulo" disabled={ocupado} onClick={() => setAbrir({ aula: modulo.aulas[modulo.aulas.length - 1], modulo })}><Unlock size={15} aria-hidden="true" /><span>Abrir módulo</span></AppButton>}
              <AppButton variant="ghost" size="sm" aria-label={`Remover ${modulo.titulo} da jornada`} title="Remover da jornada" disabled={ocupado} onClick={() => salvarOrdem(ids.filter((id) => id !== modulo.modulo_id), `modulo-${modulo.modulo_id}`, `${modulo.titulo} saiu da jornada. O progresso dos alunos continua.`)}><X size={15} aria-hidden="true" /></AppButton>
            </>}</div>}
          >
            {erroDe(`modulo-${modulo.modulo_id}`)}
            <ol className="turma-aulas">
              {modulo.aulas.map((aula) => (
                <li key={aula.aula_id} className={`turma-aula is-${aula.estado}`}>
                  <div className="turma-aula-info">
                    <span className="turma-aula-titulo">Aula {aula.ordem} · {aula.titulo}</span>
                    <span className="turma-aula-estado">{aula.estado === 'aberta' ? <Unlock size={13} aria-hidden="true" /> : aula.estado === 'agendada' ? <CalendarClock size={13} aria-hidden="true" /> : <Lock size={13} aria-hidden="true" />}{rotuloEstado(aula)}</span>
                  </div>
                  {((ativa && aula.estado !== 'aberta') || plano.temNaAula(aula.aula_id)) && <div className="turma-aula-acoes">
                    {plano.botaoDaAula(aula)}
                    {ativa && aula.estado !== 'aberta' && <>
                    <AppButton size="sm" disabled={ocupado} onClick={() => setAbrir({ aula })}>Abrir agora</AppButton>
                    <AppButton variant="ghost" size="sm" disabled={ocupado} onClick={() => { setErroAgenda(null); setAgendar(aula); }}>{aula.estado === 'agendada' ? 'Alterar' : 'Agendar'}</AppButton>
                    {aula.estado === 'agendada' && <AppButton variant="ghost" size="sm" disabled={ocupado} onClick={() => void executar(`aula-${aula.aula_id}`, () => cancelarAberturaAula(turmaId, aula.aula_id, empresaId), `Agendamento de ${aula.titulo} cancelado.`)}>Cancelar</AppButton>}
                    </>}
                  </div>}
                  {erroDe(`aula-${aula.aula_id}`)}
                </li>
              ))}
              {!modulo.aulas.length && <li className="turma-aula is-vazia">Módulo sem aulas ativas.</li>}
            </ol>
          </ModuloCard>
        ))}
      </ol>}
      {ativa && !rascunho && jornada.catalogo.length > 0 && <div className="turma-catalogo">
        <AppSelect aria-label="Módulo do catálogo para adicionar" value={adicionar} disabled={ocupado} onChange={(event) => setAdicionar(event.target.value)}>
          <option value="">Adicionar módulo do catálogo</option>
          {jornada.catalogo.map((modulo) => <option key={modulo.modulo_id} value={String(modulo.modulo_id)}>{modulo.titulo}</option>)}
        </AppSelect>
        <AppButton size="control" disabled={!adicionar || ocupado} onClick={() => { const id = Number(adicionar); setAdicionar(''); salvarOrdem([...ids, id], 'geral', 'Módulo adicionado ao fim da jornada.'); }}>Adicionar</AppButton>
      </div>}
      <AbrirDialog jornada={jornada} alvo={abrir} ocupado={ocupado} onConfirmar={(alvo) => void abrirAgora(alvo)} onClose={() => setAbrir(null)} />
      {plano.dialogo}
      {agendar && <AberturaAulaDialog titulo={agendar.titulo} abreEm={agendar.estado === 'agendada' ? agendar.abre_em : null} salvando={ocupado} erro={erroAgenda} onConfirmar={(iso) => void confirmarAgenda(iso)} onClose={() => setAgendar(null)} />}
    </section>
  );
}
