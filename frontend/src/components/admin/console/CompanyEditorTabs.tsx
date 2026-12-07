import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useSomenteLeitura } from '@/hooks/useSomenteLeitura';
import { useAdminUnsavedChanges } from '@/hooks/useAdminUnsavedChanges';
import { adminQueryKey } from '@/lib/adminCache';
import { DEFAULT_PALETTES } from '@/lib/defaultPalettes';
import { optimizeImageUpload } from '@/lib/optimizeImageUpload';
import { getTema, getCompanyParameters, updateCompanySettings, presignLogo, type TemaEmpresa } from '@/services/admin';
import type { CompanyParameters } from '@/config/features';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { CompanyRegistrationFields } from '../CompanyRegistrationFields';
import { getCompanyRegistration, registrationDraft, registrationChanges, companyError, type CompanyRegistrationDraft, type CompanyRegistrationData } from '@/services/companyRegistration';
import { AdminPageHeader } from '../AdminListLayout';
import { CompanyParametersTab } from '../CompanyParametersTab';
import { AdminRecordCard } from './AdminRecordCard';
import { AdminFeedback } from './AdminFeedback';
import { CompanyAppearanceFields } from './CompanyAppearanceFields';
import { companyEditorPath, companyEditorTabs, resolveCompanyEditorTab, type CompanyEditorTab } from './companyEditorNavigation';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';

type Draft = { nome: string; paleta: NonNullable<TemaEmpresa['paleta']>; logo_url: string | null; parametros: CompanyParameters; cadastro: CompanyRegistrationDraft };
function toDraft(theme: TemaEmpresa, parameters: CompanyParameters, cadastro: Partial<CompanyRegistrationData>): Draft {
  return { nome: theme.nome, paleta: theme.paleta ?? DEFAULT_PALETTES[0].paleta, logo_url: theme.logo_url, parametros: parameters, cadastro: registrationDraft(cadastro) };
}

export function CompanyEditorTabs({ empresaId, fallbackTab }: { empresaId: number; fallbackTab: CompanyEditorTab }) {
  const location = useLocation();
  const somenteLeitura = useSomenteLeitura();
  const { user } = useCurrentUser();
  const tab = resolveCompanyEditorTab(location.search, fallbackTab);
  const query = useCachedQuery(adminQueryKey('theme', empresaId, { editor: 'all-settings' }), async () => {
    const [theme, parameters, registration] = await Promise.all([getTema(empresaId), getCompanyParameters(empresaId), getCompanyRegistration(empresaId)]);
    return { theme, parameters, registration };
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const dataForm = useRef<HTMLFormElement>(null);
  const [baseline, setBaseline] = useState<Draft | null>(null);
  const [theme, setTheme] = useState<TemaEmpresa | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [failedPreview, setFailedPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const objectUrl = useRef<string | null>(null);
  const dirty = Boolean(draft && baseline && JSON.stringify(draft) !== JSON.stringify(baseline));
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const busy = saving || uploading;
  const releasePreview = () => { if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); objectUrl.current = null; };
  useEffect(() => () => { if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); }, []);
  useEffect(() => {
    if (!query.data || dirtyRef.current) return;
    const next = toDraft(query.data.theme, query.data.parameters, query.data.registration.cadastro);
    setTheme(query.data.theme); setDraft(next); setBaseline(next); setLogoPreview(query.data.theme.logo_preview_url); setFailedPreview(null);
  }, [query.data]);
  const save = async () => {
    if (!draft || !baseline || !dirty || busy || query.error || (tab === 'data' && !dataForm.current?.reportValidity())) return false;
    if (draft.nome.trim().length < 2 || draft.nome.trim().length > 100) {
      setFeedback({ text: 'Informe um nome entre 2 e 100 caracteres na aba Dados cadastrais.', error: true }); return false;
    }
    setSaving(true); setFeedback(null);
    try {
      const result = await updateCompanySettings(empresaId, { ...draft, nome: draft.nome.trim(), cadastro: registrationChanges(draft.cadastro, baseline.cadastro) });
      const next = toDraft(result.tema, result.parametros, result.cadastro ?? draft.cadastro);
      setDraft(next); setBaseline(next); setTheme(result.tema); setLogoPreview(result.tema.logo_preview_url); setFailedPreview(null); releasePreview();
      setFeedback({ text: 'Dados cadastrais, aparência e funcionalidades salvos.' }); return true;
    } catch (error) { setFeedback({ text: companyError(error, 'Não foi possível salvar a empresa. As alterações das três abas foram preservadas.'), error: true }); return false; }
    finally { setSaving(false); }
  };
  const reset = () => {
    if (!baseline || busy) return;
    setDraft(baseline); setLogoPreview(theme?.logo_preview_url ?? null); setFailedPreview(null); releasePreview(); setFeedback(null);
  };
  const { prompt } = useAdminUnsavedChanges(dirty || uploading, save, busy,
    next => next.pathname === companyEditorPath(empresaId, 'data'));
  const uploadLogo = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file || busy || !draft) return;
    if (!['image/png', 'image/webp', 'image/jpeg'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setFeedback({ text: 'Use PNG, WEBP ou JPEG de até 2 MB.', error: true }); return;
    }
    setUploading(true); setFeedback(null);
    let preview: string | null = null;
    try {
      const optimized = await optimizeImageUpload(file, { maxWidth: 1024, maxHeight: 512 });
      preview = URL.createObjectURL(optimized);
      const { uploadUrl, fields, key } = await presignLogo(optimized.type, empresaId);
      const form = new FormData(); Object.entries(fields).forEach(([field, value]) => form.append(field, value)); form.append('file', optimized);
      if (!(await fetch(uploadUrl, { method: 'POST', body: form })).ok) throw new Error('upload failed');
      releasePreview(); objectUrl.current = preview; setLogoPreview(preview); preview = null;
      setDraft(current => current ? { ...current, logo_url: key } : current); setFailedPreview(null);
      setFeedback({ text: 'Logo enviado. Clique em Salvar para aplicar as alterações da empresa.' });
    } catch { setFeedback({ text: 'Não foi possível enviar o logo.', error: true }); }
    finally { if (preview) URL.revokeObjectURL(preview); setUploading(false); }
  };
  const returnTo = typeof location.state?.returnTo === 'string' && (location.state.returnTo === '/admin/empresas' || location.state.returnTo.startsWith('/admin/empresas?')) ? location.state.returnTo : '/admin/empresas';
  return <>{prompt}<section className="admin-company-editor" aria-busy={busy || query.loading}>
    <header className="admin-company-editor-heading">
      <h2>{theme?.nome ?? `Empresa #${empresaId}`}</h2>
      <div className="admin-company-editor-actions">
        <Link className="admin-console-back-link" to={returnTo} state={{ selectedId: empresaId }}><ArrowLeft size={16} /> Voltar</Link>
        {!somenteLeitura && <>
        <AppButton variant="ghost" icon={<RotateCcw size={15} />} disabled={!dirty || busy} onClick={reset}>Restaurar</AppButton>
        <AppButton disabled={!dirty || busy || query.loading} onClick={() => void save()}>{saving ? 'Salvando…' : uploading ? 'Enviando…' : 'Salvar'}</AppButton>
        </>}
      </div>
    </header>
    <nav className="admin-company-editor-tabs" aria-label="Seções do cadastro da empresa">
      {companyEditorTabs.map(item => <Link key={item.id} to={companyEditorPath(empresaId, item.id)} state={{ ...location.state, returnTo }} aria-current={tab === item.id ? 'page' : undefined} aria-disabled={busy} onClick={event => { if (busy) event.preventDefault(); }}>{item.label}</Link>)}
    </nav>
    {feedback && <AdminFeedback variant={feedback.error ? 'error' : 'success'}>{feedback.text}</AdminFeedback>}
    {!draft ? query.error ? <AdminFeedback variant="error">Não foi possível carregar a empresa. <button type="button" onClick={query.refetch}>Tentar novamente</button></AdminFeedback> : <LoadingIndicator label="Carregando empresa" /> : <fieldset className="admin-console-readonly-fieldset" disabled={somenteLeitura}>
      {tab === 'data' && <section><AdminPageHeader title="Dados cadastrais" description="Identificação da unidade, contato institucional e endereço." /><AdminRecordCard>
        {!query.data?.registration.completo && <p className="company-registration-note">Cadastro ainda incompleto. Os acessos existentes continuam disponíveis.</p>}
        <form ref={dataForm} onSubmit={event => { event.preventDefault(); void save(); }}><CompanyRegistrationFields nome={draft.nome} onNomeChange={nome => setDraft({ ...draft, nome })} value={draft.cadastro} onChange={cadastro => setDraft({ ...draft, cadastro })} disabled={busy || Boolean(query.error)} empresaId={empresaId} /></form>
      </AdminRecordCard></section>}
      {tab === 'appearance' && <section className="admin-console-settings"><AdminPageHeader title="Aparência" description="Personalize o logo e as cores da experiência da empresa." /><CompanyAppearanceFields theme={theme} palette={draft.paleta} setPalette={update => setDraft(current => current ? { ...current, paleta: typeof update === 'function' ? update(current.paleta) : update } : current)} logoKey={draft.logo_url} logoPreview={logoPreview} failedPreview={failedPreview} setFailedPreview={setFailedPreview} saving={saving} uploading={uploading} uploadLogo={uploadLogo} removeLogo={() => { setDraft({ ...draft, logo_url: null }); setLogoPreview(null); releasePreview(); }} user={user} /></section>}
      {tab === 'features' && <section className="admin-console-settings"><CompanyParametersTab parameters={draft.parametros} setParameters={parametros => setDraft({ ...draft, parametros })} canEdit={!busy && !somenteLeitura} saving={busy} /></section>}
    </fieldset>}
  </section></>;
}
