import { useCallback, useEffect, useState } from 'react';
import type { OrdenacaoGrid } from '@/components/admin/console/AdminDataGrid';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { listarDesafios, listarPerguntas, removerPergunta, salvarPergunta, type DesafioResumo, type Pergunta } from '@/services/jogosAdmin';
import { ConteudoLista } from './ConteudoLista';
import { Campo, FormularioBase } from './FormularioBase';
import { mensagemDeErro, useConteudo } from './useConteudo';

interface Rascunho { id?: number; challenge_id: string; text: string; options: string[]; correct_index: number; explanation: string }
const vazio = (desafio?: DesafioResumo): Rascunho => ({ challenge_id: String(desafio?.id ?? ''), text: '', options: ['', '', ''], correct_index: 0, explanation: '' });

export function PerguntasQuiz() {
  const [desafios, setDesafios] = useState<DesafioResumo[]>([]);
  const [filtro, setFiltro] = useState('');
  const carregar = useCallback((busca: string, page: number, ordenacao: OrdenacaoGrid | null) => listarPerguntas(busca, page, filtro ? Number(filtro) : undefined, ordenacao), [filtro]);
  const lista = useConteudo(carregar);
  const [form, setForm] = useState<Rascunho | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { void listarDesafios().then(setDesafios).catch(() => undefined); }, []);
  const titulo = (id: number) => desafios.find((d) => d.id === id)?.title ?? `Desafio ${id}`;

  const salvar = async () => {
    if (!form) return;
    setSalvando(true);
    setErro(null);
    try {
      await salvarPergunta({ challenge_id: Number(form.challenge_id), text: form.text, options: form.options.filter((o) => o.trim()), correct_index: form.correct_index, explanation: form.explanation || undefined }, form.id);
      setForm(null);
      lista.recarregar();
    } catch (e) { setErro(mensagemDeErro(e)); } finally { setSalvando(false); }
  };
  const remover = async (id: number) => {
    if (!window.confirm('Remover esta pergunta? Não dá para desfazer.')) return;
    try { await removerPergunta(id); lista.recarregar(); } catch (e) { setErro(mensagemDeErro(e)); }
  };

  if (form) return <FormularioBase titulo={form.id ? 'Editar pergunta' : 'Nova pergunta'} erro={erro} salvando={salvando} onSubmit={() => void salvar()} onCancelar={() => { setForm(null); setErro(null); }}>
    <Campo rotulo="Desafio (a pergunta só aparece para quem concluiu)" largo>
      <AppSelect aria-label="Desafio" value={form.challenge_id} required onChange={(e) => setForm({ ...form, challenge_id: e.target.value })}>
        <option value="">Escolha</option>{desafios.map((d) => <option key={d.id} value={String(d.id)}>{d.title}</option>)}
      </AppSelect>
    </Campo>
    <Campo rotulo="Pergunta" largo><textarea className="app-text-input collectible-textarea" rows={2} minLength={5} maxLength={500} required value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} /></Campo>
    {form.options.map((opcao, i) => <Campo key={i} rotulo={`Alternativa ${i + 1}${form.correct_index === i ? ' (certa)' : ''}`} largo>
      <span className="jogos-opcao">
        <AppInput value={opcao} maxLength={120} required={i < 2} onChange={(e) => setForm({ ...form, options: form.options.map((o, j) => (j === i ? e.target.value : o)) })} />
        <label><input type="radio" name="certa" checked={form.correct_index === i} onChange={() => setForm({ ...form, correct_index: i })} /> Certa</label>
      </span>
    </Campo>)}
    {form.options.length < 6 && <AppButton type="button" variant="ghost" size="sm" onClick={() => setForm({ ...form, options: [...form.options, ''] })}>Adicionar alternativa</AppButton>}
    <Campo rotulo="Explicação mostrada depois da resposta" largo><textarea className="app-text-input collectible-textarea" rows={2} maxLength={500} value={form.explanation} onChange={(e) => setForm({ ...form, explanation: e.target.value })} /></Campo>
  </FormularioBase>;

  return <ConteudoLista rotulo="perguntas" ordenacao={lista.ordenacao} onOrdenacao={lista.setOrdenacao} dados={lista.dados} erro={lista.erro} busca={lista.busca} onBusca={lista.setBusca} onPagina={lista.setPage}
    onNovo={() => setForm(vazio(desafios[0]))}
    extra={<AppSelect aria-label="Filtrar por desafio" value={filtro} onChange={(e) => { setFiltro(e.target.value); lista.setPage(1); }}><option value="">Todos os desafios</option>{desafios.map((d) => <option key={d.id} value={String(d.id)}>{d.title}</option>)}</AppSelect>}
    titulo={(p: Pergunta) => p.text}
    detalhe={(p: Pergunta) => `${titulo(p.challenge_id)} · certa: ${p.options[p.correct_index]}${p.explanation ? '' : ' · sem explicação'}`}
    onEditar={(p: Pergunta) => setForm({ id: p.id, challenge_id: String(p.challenge_id), text: p.text, options: p.options, correct_index: p.correct_index, explanation: p.explanation ?? '' })}
    onRemover={(p: Pergunta) => void remover(p.id)} />;
}
