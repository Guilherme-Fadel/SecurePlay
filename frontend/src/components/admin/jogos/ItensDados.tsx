import { useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { listarItens, salvarItem, type ItemDados, type NivelDado } from '@/services/jogosAdmin';
import { ConteudoLista } from './ConteudoLista';
import { Campo, FormularioBase } from './FormularioBase';
import { mensagemDeErro, useConteudo } from './useConteudo';

const NIVEIS: Record<NivelDado, string> = { publico: 'Público', interno: 'Interno', confidencial: 'Confidencial', secreto: 'Secreto' };
interface Rascunho { id?: number; label: string; correct_level: NivelDado; explanation: string; active: boolean }
const vazio: Rascunho = { label: '', correct_level: 'publico', explanation: '', active: true };

export function ItensDados() {
  const lista = useConteudo(listarItens);
  const [form, setForm] = useState<Rascunho | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const enviar = async (r: Rascunho) => {
    setSalvando(true);
    setErro(null);
    try {
      await salvarItem({ label: r.label, correct_level: r.correct_level, explanation: r.explanation, active: r.active }, r.id);
      setForm(null);
      lista.recarregar();
    } catch (e) { setErro(mensagemDeErro(e)); } finally { setSalvando(false); }
  };

  if (form) return <FormularioBase titulo={form.id ? 'Editar item' : 'Novo item'} erro={erro} salvando={salvando} onSubmit={() => void enviar(form)} onCancelar={() => { setForm(null); setErro(null); }}>
    <Campo rotulo="Informação a classificar" largo><AppInput minLength={2} maxLength={120} required value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} /></Campo>
    <Campo rotulo="Nível correto"><AppSelect aria-label="Nível correto" value={form.correct_level} onChange={(e) => setForm({ ...form, correct_level: e.target.value as NivelDado })}>{Object.entries(NIVEIS).map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}</AppSelect></Campo>
    <Campo rotulo="Situação"><AppSelect aria-label="Situação" value={form.active ? 'ativo' : 'inativo'} onChange={(e) => setForm({ ...form, active: e.target.value === 'ativo' })}><option value="ativo">Ativo (aparece no jogo)</option><option value="inativo">Desativado</option></AppSelect></Campo>
    <Campo rotulo="Explicação mostrada depois da resposta" largo><textarea className="app-text-input collectible-textarea" rows={2} minLength={5} maxLength={500} required value={form.explanation} onChange={(e) => setForm({ ...form, explanation: e.target.value })} /></Campo>
  </FormularioBase>;

  return <ConteudoLista rotulo="itens" dados={lista.dados} erro={lista.erro} busca={lista.busca} onBusca={lista.setBusca} onPagina={lista.setPage} onNovo={() => setForm(vazio)}
    linha={(i: ItemDados) => <>
      <div><strong>{i.label}</strong><small>{NIVEIS[i.correct_level]}{i.active ? '' : ' · desativado'}</small></div>
      <div className="jogos-acoes">
        <AppButton variant="ghost" size="sm" onClick={() => setForm({ id: i.id, label: i.label, correct_level: i.correct_level, explanation: i.explanation, active: i.active })}>Editar</AppButton>
        <AppButton variant="ghost" size="sm" onClick={() => void salvarItem({ label: i.label, correct_level: i.correct_level, explanation: i.explanation, active: !i.active }, i.id).then(lista.recarregar).catch(() => undefined)}>{i.active ? 'Desativar' : 'Ativar'}</AppButton>
      </div></>} />;
}
