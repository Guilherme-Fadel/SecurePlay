import { useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { FieldError } from '@/components/admin/collectibles/FormSection';
import { mensagemDeErro } from '@/components/admin/turmas/turmaUi';
import { atualizarMetadados, type AulaDetalheAdmin, type AulaMetadados, type TipoAula } from '@/services/adminAulas';

export const NOME_TIPO: Record<TipoAula, string> = { texto: 'Leitura', video: 'Vídeo', quadrinho: 'Quadrinho' };

type Formulario = { [K in keyof AulaMetadados]: AulaMetadados[K] };

const doDetalhe = (aula: AulaDetalheAdmin['aula']): Formulario => ({
  title: aula.title, description: aula.description ?? '', type: aula.type, xp: aula.xp, duration: aula.duration, section_name: aula.section_name ?? '',
});

/** Título, descrição, formato principal, XP e duração. Salva à parte do conteúdo. */
export function EditorDados({ aula, onSalvo, onSujo }: { aula: AulaDetalheAdmin['aula']; onSalvo: (aula: AulaDetalheAdmin['aula']) => void; onSujo: (sujo: boolean) => void }) {
  const [form, setForm] = useState<Formulario>(() => doDetalhe(aula));
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string } | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const set = (patch: Partial<Formulario>) => { setForm((f) => ({ ...f, ...patch })); setAviso(null); onSujo(true); };

  const salvar = async () => {
    if (!form.title.trim()) { setErros({ title: 'Informe o título da aula' }); return; }
    setSalvando(true);
    setErros({});
    try {
      const detalhe = await atualizarMetadados(aula.id, { ...form, title: form.title.trim() });
      onSalvo(detalhe.aula);
      onSujo(false);
      setForm(doDetalhe(detalhe.aula));
      setAviso({ erro: false, texto: 'Dados salvos.' });
    } catch (error) {
      const lista = (error as { response?: { data?: { erros?: { caminho: string; mensagem: string }[] } } }).response?.data?.erros;
      if (Array.isArray(lista)) setErros(Object.fromEntries(lista.map((e) => [e.caminho, e.mensagem])));
      setAviso({ erro: true, texto: mensagemDeErro(error, 'Não foi possível salvar os dados.') });
    } finally {
      setSalvando(false);
    }
  };

  return <section className="admin-console-settings-card" aria-label="Dados da aula">
    {aviso && <AdminFeedback variant={aviso.erro ? 'error' : 'success'}>{aviso.texto}</AdminFeedback>}
    <fieldset className="collectible-form-fieldset" disabled={salvando}>
      <div className="admin-form-grid collectible-form-grid">
        <label className="admin-console-setting-field is-wide"><span>Título</span>
          <AppInput value={form.title} maxLength={150} aria-invalid={erros.title ? true : undefined} onChange={(e) => set({ title: e.target.value })} />
          <FieldError>{erros.title}</FieldError>
        </label>
        <label className="admin-console-setting-field is-wide"><span>Descrição</span>
          <textarea className="app-text-input collectible-textarea" rows={3} maxLength={1000} value={form.description} aria-invalid={erros.description ? true : undefined} onChange={(e) => set({ description: e.target.value })} />
          <FieldError>{erros.description}</FieldError>
        </label>
        <label className="admin-console-setting-field"><span>Formato principal</span>
          <AppSelect aria-label="Formato principal" value={form.type} onChange={(e) => set({ type: e.target.value as TipoAula })}>
            {(Object.keys(NOME_TIPO) as TipoAula[]).map((t) => <option key={t} value={t}>{NOME_TIPO[t]}</option>)}
          </AppSelect>
          <small>Só define o ícone e o rótulo na trilha; o conteúdo pode misturar blocos.</small>
        </label>
        <label className="admin-console-setting-field"><span>Seção no módulo</span>
          <AppInput value={form.section_name} maxLength={100} aria-invalid={erros.section_name ? true : undefined} onChange={(e) => set({ section_name: e.target.value })} />
          <FieldError>{erros.section_name}</FieldError>
        </label>
        <label className="admin-console-setting-field"><span>XP</span>
          <input className="app-text-input" type="number" min={0} max={10000} value={form.xp} onChange={(e) => set({ xp: Math.max(0, Math.min(10000, Math.round(Number(e.target.value) || 0))) })} />
        </label>
        <label className="admin-console-setting-field"><span>Duração (minutos)</span>
          <input className="app-text-input" type="number" min={0} max={600} value={form.duration} onChange={(e) => set({ duration: Math.max(0, Math.min(600, Math.round(Number(e.target.value) || 0))) })} />
        </label>
      </div>
    </fieldset>
    <div className="aula-adicionar"><AppButton disabled={salvando} onClick={() => void salvar()}>{salvando ? 'Salvando…' : 'Salvar dados'}</AppButton></div>
  </section>;
}
