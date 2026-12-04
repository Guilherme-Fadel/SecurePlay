import { useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { listarAmostras, salvarAmostra, type AmostraPhishing } from '@/services/jogosAdmin';
import { ConteudoLista } from './ConteudoLista';
import { Campo, FormularioBase } from './FormularioBase';
import { mensagemDeErro, useConteudo } from './useConteudo';

interface Rascunho { id?: number; kind: AmostraPhishing['kind']; sender: string; subject: string; url: string; body: string; is_phishing: boolean; signals: string; explanation: string; difficulty: AmostraPhishing['difficulty']; active: boolean }
const vazio: Rascunho = { kind: 'email', sender: '', subject: '', url: '', body: '', is_phishing: true, signals: '', explanation: '', difficulty: 'iniciante', active: true };
const TIPOS = { email: 'E-mail', site: 'Site', message: 'Mensagem' };

export function AmostrasPhishing() {
  const lista = useConteudo(listarAmostras);
  const [form, setForm] = useState<Rascunho | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const enviar = async (r: Rascunho) => {
    setSalvando(true);
    setErro(null);
    try {
      await salvarAmostra({
        kind: r.kind, content: { sender: r.sender || undefined, subject: r.subject || undefined, url: r.url || undefined, body: r.body },
        is_phishing: r.is_phishing, signals: r.is_phishing ? r.signals.split(',').map((s) => s.trim()).filter(Boolean) : [],
        explanation: r.explanation, difficulty: r.difficulty, active: r.active,
      }, r.id);
      setForm(null);
      lista.recarregar();
    } catch (e) { setErro(mensagemDeErro(e)); } finally { setSalvando(false); }
  };
  const alternarAtivo = (a: AmostraPhishing) => void salvarAmostra({ kind: a.kind, content: a.content, is_phishing: a.is_phishing, signals: a.signals, explanation: a.explanation, difficulty: a.difficulty, active: !a.active }, a.id).then(lista.recarregar).catch((e) => setErro(mensagemDeErro(e)));

  if (form) return <FormularioBase titulo={form.id ? 'Editar mensagem' : 'Nova mensagem'} erro={erro} salvando={salvando} onSubmit={() => void enviar(form)} onCancelar={() => { setForm(null); setErro(null); }}>
    <Campo rotulo="Tipo"><AppSelect aria-label="Tipo" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Rascunho['kind'] })}><option value="email">E-mail</option><option value="site">Site</option><option value="message">Mensagem</option></AppSelect></Campo>
    <Campo rotulo="Nível"><AppSelect aria-label="Nível" value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: e.target.value as Rascunho['difficulty'] })}><option value="iniciante">Iniciante</option><option value="intermediario">Intermediário</option><option value="avancado">Avançado</option></AppSelect></Campo>
    <Campo rotulo="Remetente (opcional)"><AppInput maxLength={120} value={form.sender} onChange={(e) => setForm({ ...form, sender: e.target.value })} /></Campo>
    <Campo rotulo="Assunto (opcional)"><AppInput maxLength={160} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></Campo>
    <Campo rotulo="Endereço (opcional)" largo><AppInput maxLength={200} value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} /></Campo>
    <Campo rotulo="Texto da mensagem" largo><textarea className="app-text-input collectible-textarea" rows={3} minLength={5} maxLength={600} required value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></Campo>
    <Campo rotulo="É golpe?"><AppSelect aria-label="É golpe" value={form.is_phishing ? 'sim' : 'nao'} onChange={(e) => setForm({ ...form, is_phishing: e.target.value === 'sim' })}><option value="sim">Sim, é golpe</option><option value="nao">Não, é segura</option></AppSelect></Campo>
    {form.is_phishing && <Campo rotulo="Sinais do golpe (separados por vírgula)"><AppInput maxLength={200} placeholder="url, urgência, remetente" value={form.signals} onChange={(e) => setForm({ ...form, signals: e.target.value })} /></Campo>}
    <Campo rotulo="Explicação mostrada depois da resposta" largo><textarea className="app-text-input collectible-textarea" rows={2} minLength={5} maxLength={500} required value={form.explanation} onChange={(e) => setForm({ ...form, explanation: e.target.value })} /></Campo>
    <Campo rotulo="Situação"><AppSelect aria-label="Situação" value={form.active ? 'ativo' : 'inativo'} onChange={(e) => setForm({ ...form, active: e.target.value === 'ativo' })}><option value="ativo">Ativa (aparece no jogo)</option><option value="inativo">Desativada</option></AppSelect></Campo>
  </FormularioBase>;

  return <ConteudoLista rotulo="mensagens" dados={lista.dados} erro={lista.erro} busca={lista.busca} onBusca={lista.setBusca} onPagina={lista.setPage} onNovo={() => setForm(vazio)}
    linha={(a: AmostraPhishing) => <>
      <div><strong>{TIPOS[a.kind]} · {a.is_phishing ? 'golpe' : 'segura'} · {a.difficulty}{a.active ? '' : ' · desativada'}</strong><small>{a.content.subject ?? a.content.body}</small></div>
      <div className="jogos-acoes">
        <AppButton variant="ghost" size="sm" onClick={() => setForm({ id: a.id, kind: a.kind, sender: a.content.sender ?? '', subject: a.content.subject ?? '', url: a.content.url ?? '', body: a.content.body, is_phishing: a.is_phishing, signals: a.signals.join(', '), explanation: a.explanation, difficulty: a.difficulty, active: a.active })}>Editar</AppButton>
        <AppButton variant="ghost" size="sm" onClick={() => alternarAtivo(a)}>{a.active ? 'Desativar' : 'Ativar'}</AppButton>
      </div></>} />;
}
