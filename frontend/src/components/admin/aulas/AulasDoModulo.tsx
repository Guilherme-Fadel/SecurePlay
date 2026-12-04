import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { mensagemDeErro } from '@/components/admin/turmas/turmaUi';
import { criarAula, excluirAula, reordenarAulas, type AulaResumoAdmin, type ModuloAdmin, type TipoAula } from '@/services/adminAulas';
import { mover } from './documentoEditor';
import { NOME_TIPO } from './EditorDados';
import { aulaPath } from './aulasRotas';

function situacao(aula: AulaResumoAdmin): { texto: string; tom: string } {
  if (aula.formato_conteudo === 'legado') return { texto: 'Formato antigo', tom: 'antigo' };
  if (!aula.publicada) return { texto: aula.active ? 'Sem versão no ar' : 'Nunca publicada', tom: 'oculta' };
  if (aula.active) return { texto: aula.rascunho_atualizado_em ? 'No ar · rascunho aberto' : 'No ar', tom: 'ar' };
  return { texto: 'Oculta', tom: 'oculta' };
}

function NovaAula({ modulo, onCriada }: { modulo: ModuloAdmin; onCriada: (id: number) => void }) {
  const [titulo, setTitulo] = useState('');
  const [tipo, setTipo] = useState<TipoAula>('texto');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const criar = async () => {
    if (!titulo.trim()) { setErro('Informe o título da aula.'); return; }
    setOcupado(true);
    setErro(null);
    try {
      const { aula } = await criarAula({ modulo_id: modulo.id, title: titulo.trim(), type: tipo });
      onCriada(aula.id);
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível criar a aula.'));
      setOcupado(false);
    }
  };
  return <form className="aula-nova" onSubmit={(e) => { e.preventDefault(); void criar(); }}>
    <AppInput aria-label={`Título da nova aula em ${modulo.title}`} placeholder="Título da nova aula" maxLength={150} value={titulo} onChange={(e) => setTitulo(e.target.value)} />
    <AppSelect aria-label="Formato principal" value={tipo} onChange={(e) => setTipo(e.target.value as TipoAula)}>
      {(Object.keys(NOME_TIPO) as TipoAula[]).map((t) => <option key={t} value={t}>{NOME_TIPO[t]}</option>)}
    </AppSelect>
    <AppButton type="submit" size="control" disabled={ocupado}>{ocupado ? 'Criando…' : 'Criar aula'}</AppButton>
    {erro && <small className="collectible-field-error" role="alert">{erro}</small>}
  </form>;
}

function LinhaAula({ aula, indice, total, ocupado, onMover, onExcluir }: {
  aula: AulaResumoAdmin; indice: number; total: number; ocupado: boolean; onMover: (para: number) => void; onExcluir: () => void;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const s = situacao(aula);
  const excluivel = !aula.publicada && !aula.active;
  return <li className="aula-linha">
    <span className="aula-linha-num">{indice + 1}</span>
    <span className="aula-linha-titulo">
      {aula.formato_conteudo === 'blocos' ? <Link to={aulaPath(aula.id)}>{aula.title}</Link> : <strong>{aula.title}</strong>}
      <small>{NOME_TIPO[aula.type]} · {aula.xp} XP{aula.section_name ? ` · ${aula.section_name}` : ''}</small>
    </span>
    <span className={`aula-chip is-${s.tom}`}>{s.texto}</span>
    <span className="aula-ordem">
      <AppButton variant="ghost" size="sm" aria-label={`Subir ${aula.title}`} disabled={ocupado || indice === 0} onClick={() => onMover(indice - 1)}>↑</AppButton>
      <AppButton variant="ghost" size="sm" aria-label={`Descer ${aula.title}`} disabled={ocupado || indice === total - 1} onClick={() => onMover(indice + 1)}>↓</AppButton>
      {excluivel && (confirmar
        ? <AppButton variant="secondary" size="sm" className="collectible-danger-button" disabled={ocupado} onClick={onExcluir}>Confirmar exclusão</AppButton>
        : <AppButton variant="ghost" size="sm" aria-label={`Excluir ${aula.title}`} disabled={ocupado} onClick={() => setConfirmar(true)}>Excluir</AppButton>)}
    </span>
  </li>;
}

/** Aulas de um módulo, na ordem da trilha: abrir o editor, reordenar, excluir e criar. */
export function AulasDoModulo({ modulo, onMudou }: { modulo: ModuloAdmin; onMudou: () => Promise<void> }) {
  const navigate = useNavigate();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const agir = async (acao: () => Promise<void>, falha: string) => {
    setOcupado(true);
    setErro(null);
    try { await acao(); } catch (e) { setErro(mensagemDeErro(e, falha)); }
    await onMudou();
    setOcupado(false);
  };
  return <section className="admin-console-settings-card aula-modulo" aria-label={`Aulas de ${modulo.title}`}>
    {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
    {modulo.aulas.length === 0 && <p className="aula-vazio">Este módulo ainda não tem aulas. Crie a primeira abaixo.</p>}
    <ol className="aula-linhas">
      {modulo.aulas.map((aula, i) => <LinhaAula key={aula.id} aula={aula} indice={i} total={modulo.aulas.length} ocupado={ocupado}
        onMover={(para) => void agir(() => reordenarAulas(modulo.id, mover(modulo.aulas, i, para).map((a) => a.id)), 'Não foi possível reordenar.')}
        onExcluir={() => void agir(() => excluirAula(aula.id), 'Não foi possível excluir a aula.')} />)}
    </ol>
    <NovaAula modulo={modulo} onCriada={(id) => navigate(aulaPath(id))} />
  </section>;
}
