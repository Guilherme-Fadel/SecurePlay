import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { AdminPageHeader } from '@/components/admin/AdminListLayout';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { mensagemDeErro } from '@/components/admin/turmas/turmaUi';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { Modal } from '@/components/ui/modal';
import { useAdminUnsavedChanges } from '@/hooks/useAdminUnsavedChanges';
import {
  createAdminAchievement, deleteAdminAchievement, listAchievementOptions, publishAdminAchievement, updateAdminAchievement,
  type AchievementOption, type AdminAchievement,
} from '@/services/adminAchievements';
import {
  buildBody, CATEGORY_ICON, emptyForm, formOf, hasErrors, previewNode, pruneErrors, sameForm, validateForm,
  type AchievementForm, type FormErrors,
} from './adminAchievementsModel';
import { AchievementArtField } from './AchievementArtField';
import { AchievementDataFields, AchievementRewardField, AchievementRuleFields } from './AchievementFields';
import { AchievementPreview } from './AchievementPreview';

interface AchievementFormPageProps {
  record?: AdminAchievement;
  onBack: () => void;
  /** Depois de cada salvamento: o histórico passa a guardar a versão salva. */
  onSaved: (row: AdminAchievement) => void;
  onDeleted: () => void;
}

type Feedback = { text: string; error?: boolean };

/** Opções de "conquista anterior"; num cadastro novo, também sugerem a próxima ordem livre. */
function useOptions(onFirstLoad: (options: AchievementOption[]) => void) {
  const [options, setOptions] = useState<AchievementOption[]>([]);
  const first = useRef(onFirstLoad);
  useEffect(() => {
    let alive = true;
    listAchievementOptions().then((rows) => { if (alive) { setOptions(rows); first.current(rows); } }, () => { /* Sem opções o formulário segue sem conquista anterior. */ });
    return () => { alive = false; };
  }, []);
  return options;
}

/** Salvar (nasce inativa), Ativar e Excluir. O backend valida de novo e explica a recusa; o que foi digitado fica. */
function useAchievementSave(record: AdminAchievement | undefined, form: AchievementForm, onPersisted: (row: AdminAchievement) => void) {
  const [saved, setSaved] = useState<AdminAchievement | null>(record ?? null);
  const [found, setFound] = useState<{ errors: FormErrors; against: AchievementForm } | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const remember = (row: AdminAchievement) => { setSaved(row); onPersisted(row); };
  const run = async (activate: boolean) => {
    const problems = validateForm(form);
    setFound({ errors: problems, against: form });
    setFeedback(null);
    if (hasErrors(problems)) { setFeedback({ text: 'Corrija os campos destacados antes de salvar.', error: true }); return; }
    setBusy(true);
    try {
      const body = buildBody(form);
      const row = saved ? await updateAdminAchievement(saved.id, body) : await createAdminAchievement(body);
      remember(row);
      if (!activate) { setFeedback({ text: row.active ? 'Alterações salvas.' : 'Salva como inativa.' }); return; }
      try {
        remember(await publishAdminAchievement(row.id));
        setFeedback({ text: 'Conquista ativada.' });
      } catch (error) {
        setFeedback({ text: `Salva como inativa, mas não foi ativada. ${mensagemDeErro(error, 'Não foi possível ativar.')}`, error: true });
      }
    } catch (error) {
      setFeedback({ text: mensagemDeErro(error, 'Não foi possível salvar.'), error: true });
    } finally { setBusy(false); }
  };
  const errors = found ? pruneErrors(found.errors, found.against, form) : {};
  return { saved, errors, busy, feedback, run };
}

function useDelete(id: number | null, onDeleted: () => void) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = async () => {
    if (id === null || busy) return;
    setBusy(true); setError(null);
    try { await deleteAdminAchievement(id); setOpen(false); onDeleted(); }
    catch (failure) { setError(mensagemDeErro(failure, 'Não foi possível excluir.')); }
    finally { setBusy(false); }
  };
  return { open, busy, error, ask: () => { setError(null); setOpen(true); }, cancel: () => { if (!busy) setOpen(false); }, confirm };
}

interface FormActionsProps { saved: AdminAchievement | null; busy: boolean; onBack: () => void; onSave: () => void; onActivate: () => void; onDelete: () => void }

/** Excluir (salva e sem ganhadores), Voltar, Salvar (primary) e Ativar (enquanto inativa). */
function FormActions({ saved, busy, onBack, onSave, onActivate, onDelete }: FormActionsProps) {
  const deletable = saved !== null && saved.unlockedCount === 0;
  return <div className="admin-console-setting-actions">
    {deletable && <AppButton variant="ghost" className="collectible-danger-button collectible-form-delete" icon={<Trash2 size={16} aria-hidden="true" />} disabled={busy} onClick={onDelete}>Excluir</AppButton>}
    <AppButton variant="ghost" icon={<ArrowLeft size={16} aria-hidden="true" />} onClick={onBack}>Voltar</AppButton>
    <AppButton variant="primary" disabled={busy} onClick={onSave}>{busy ? 'Salvando…' : saved?.active ? 'Salvar alterações' : 'Salvar inativa'}</AppButton>
    {!saved?.active && <AppButton variant="secondary" disabled={busy} onClick={onActivate}>{saved ? 'Ativar' : 'Salvar e ativar'}</AppButton>}
  </div>;
}

/** Com ganhadores: explica o que editar muda e por que não há Excluir. */
function WinnersNotice({ winners }: { winners: number }) {
  if (winners === 0) return null;
  return <p className="collectible-rule-summary">{winners.toLocaleString('pt-BR')} {winners === 1 ? 'aluno já ganhou' : 'alunos já ganharam'} esta conquista. Editar não tira dela de ninguém nem paga a recompensa de novo; para escondê-la de quem não ganhou, desative.</p>;
}

/** Confirmação da exclusão definitiva; a recusa do backend aparece no próprio diálogo. */
function DeleteDialog({ name, removal }: { name: string; removal: ReturnType<typeof useDelete> }) {
  return <Modal open={removal.open} onClose={removal.cancel} title="Excluir conquista" maxWidth="max-w-md">
    <div className="collectible-delete-dialog">
      <p>Excluir <strong>{name}</strong> de vez? Isso não pode ser desfeito. Só dá para excluir o que nenhum aluno ganhou; nesse caso, desative.</p>
      {removal.error && <AdminFeedback variant="error">{removal.error}</AdminFeedback>}
      <div className="admin-console-setting-actions">
        <AppButton variant="ghost" disabled={removal.busy} onClick={removal.cancel}>Cancelar</AppButton>
        <AppButton variant="primary" className="collectible-danger-button collectible-danger-button--solid" icon={<Trash2 size={16} aria-hidden="true" />} disabled={removal.busy} onClick={() => void removal.confirm()}>{removal.busy ? 'Excluindo…' : 'Excluir'}</AppButton>
      </div>
    </div>
  </Modal>;
}

/** Cadastro e edição: dados, regra com a contagem de hoje, recompensa e arte; ao lado, a figurinha como o aluno vê. */
export function AchievementFormPage({ record, onBack, onSaved, onDeleted }: AchievementFormPageProps) {
  const [initial, setInitial] = useState<AchievementForm>(() => (record ? formOf(record) : emptyForm()));
  const [form, setForm] = useState<AchievementForm>(initial);
  const allowNavigation = useRef(() => {});
  const persisted = (row: AdminAchievement) => { const next = formOf(row); setInitial(next); setForm(next); allowNavigation.current(); onSaved(row); };
  const { saved, errors, busy, feedback, run } = useAchievementSave(record, form, persisted);
  const options = useOptions((rows) => {
    if (record) return;
    const order = rows.reduce((max, row) => Math.max(max, row.orderIndex), -1) + 1;
    const seed = (value: AchievementForm) => (value.orderIndex ? value : { ...value, orderIndex: String(order) });
    setInitial(seed); setForm(seed);
  });
  const removal = useDelete(saved?.id ?? null, () => { allowNavigation.current(); onDeleted(); });
  const { prompt, allowNextNavigation } = useAdminUnsavedChanges(!sameForm(form, initial), undefined, busy);
  allowNavigation.current = allowNextNavigation;
  const editing = saved !== null;
  const icon = saved?.icon ?? CATEGORY_ICON[form.category];
  const set = (value: AchievementForm) => setForm(value);
  return <div className="admin-users-content collectible-form-page">
    <AdminPageHeader title={editing ? 'Editar conquista' : 'Nova conquista'} description="Defina o texto, a meta e a recompensa e confira a figurinha como o aluno vê. A conquista nasce inativa; ative quando estiver pronta."
      action={<FormActions saved={saved} busy={busy} onBack={onBack} onSave={() => void run(false)} onActivate={() => void run(true)} onDelete={removal.ask} />} />
    <div className="collectible-form-feedback">
      {feedback && <AdminFeedback variant={feedback.error ? 'error' : 'success'}>{feedback.text}</AdminFeedback>}
    </div>
    <div className="collectible-form-scroll">
      <div className="collectible-form-layout">
        <fieldset className="collectible-form-fieldset" disabled={busy}>
          <div className="collectible-form-main">
            <WinnersNotice winners={saved?.unlockedCount ?? 0} />
            <AchievementDataFields value={form} errors={errors} onChange={set} slugLocked={editing} />
            <AchievementRuleFields value={form} errors={errors} onChange={set} options={options} selfSlug={saved?.slug ?? null} editing={editing} />
            <AchievementRewardField value={form} errors={errors} onChange={set} editing={editing} />
            <AchievementArtField art={form.art} artUrl={form.artUrl} error={errors.art} onChange={(art, artUrl) => setForm({ ...form, art, artUrl })} />
          </div>
        </fieldset>
        <aside className="collectible-form-side" aria-label="Prévia da figurinha">
          <AchievementPreview won={previewNode(form, icon, 'unlocked')} next={previewNode(form, icon, 'in_progress')} />
        </aside>
      </div>
    </div>
    <DeleteDialog name={saved?.name || form.name || 'esta conquista'} removal={removal} />
    {prompt}
  </div>;
}
