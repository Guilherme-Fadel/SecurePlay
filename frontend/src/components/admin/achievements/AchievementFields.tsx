import { AppInput } from '@/components/ui/forms/AppInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { finishSlug, typeSlug } from '@/components/admin/collectibles/adminCollectiblesForm';
import { FieldError, FormSection } from '@/components/admin/collectibles/FormSection';
import type { AchievementCategory, AchievementRarity } from '@/services/achievements';
import type { AchievementOption, AchievementRequirement } from '@/services/adminAchievements';
import {
  CATEGORIES, categoryName, DESCRIPTION_MAX, RARITIES, rarityName, REQUIREMENTS, requirementSpec, REWARD_MAX, ruleSentence, SLUG_MAX, TITLE_MAX, withName,
  type AchievementForm, type FormErrors,
} from './adminAchievementsModel';
import { RulePreviewCount } from './RulePreviewCount';

interface FieldsProps {
  value: AchievementForm;
  errors: FormErrors;
  onChange: (value: AchievementForm) => void;
}

/** Título, slug, descrição em texto simples, coleção, raridade, nível, ordem e secreta. */
export function AchievementDataFields({ value, errors, onChange, slugLocked }: FieldsProps & { slugLocked: boolean }) {
  const set = (patch: Partial<AchievementForm>) => onChange({ ...value, ...patch });
  return <FormSection title="Dados da conquista" help="Título e descrição aparecem para o aluno no álbum, como texto simples. A coleção define em que página do álbum a figurinha fica; a ordem define a posição dela.">
    <div className="admin-form-grid collectible-form-grid">
      <label className="admin-console-setting-field"><span>Título</span>
        <AppInput value={value.name} maxLength={TITLE_MAX} aria-invalid={errors.name ? true : undefined} onChange={(event) => onChange(withName(value, event.target.value, slugLocked))} />
        <FieldError>{errors.name}</FieldError>
      </label>
      <label className="admin-console-setting-field"><span>Slug</span>
        <AppInput value={value.slug} maxLength={SLUG_MAX} readOnly={slugLocked} aria-invalid={errors.slug ? true : undefined} onChange={(event) => set({ slug: typeSlug(event.target.value, SLUG_MAX), slugEdited: true })} onBlur={() => set({ slug: finishSlug(value.slug) })} />
        {errors.slug ? <FieldError>{errors.slug}</FieldError> : <small>{slugLocked ? 'Identificador fixo: não muda depois de salvo.' : 'Sugerido pelo título; você pode ajustar.'}</small>}
      </label>
      <label className="admin-console-setting-field is-wide"><span>Descrição</span>
        <textarea className="app-text-input collectible-textarea" rows={3} maxLength={DESCRIPTION_MAX} value={value.description} aria-invalid={errors.description ? true : undefined} onChange={(event) => set({ description: event.target.value })} />
        {errors.description ? <FieldError>{errors.description}</FieldError> : <small>{value.description.length} de {DESCRIPTION_MAX} caracteres. Texto simples, sem marcação.</small>}
      </label>
      <label className="admin-console-setting-field"><span>Coleção</span>
        <AppSelect aria-label="Coleção" value={value.category} onChange={(event) => set({ category: event.target.value as AchievementCategory })}>
          {CATEGORIES.map((category) => <option key={category} value={category}>{categoryName(category)}</option>)}
        </AppSelect>
      </label>
      <label className="admin-console-setting-field"><span>Raridade</span>
        <AppSelect aria-label="Raridade" value={value.rarity} onChange={(event) => set({ rarity: event.target.value as AchievementRarity })}>
          {RARITIES.map((rarity) => <option key={rarity} value={rarity}>{rarityName(rarity)}</option>)}
        </AppSelect>
      </label>
      <label className="admin-console-setting-field"><span>Nível na coleção</span>
        <AppInput inputMode="numeric" value={value.tier} aria-invalid={errors.tier ? true : undefined} onChange={(event) => set({ tier: event.target.value.replace(/\D/g, '').slice(0, 2) })} />
        {errors.tier ? <FieldError>{errors.tier}</FieldError> : <small>1 é a primeira da coleção; desempata a ordem.</small>}
      </label>
      <label className="admin-console-setting-field"><span>Ordem</span>
        <AppInput inputMode="numeric" value={value.orderIndex} aria-invalid={errors.orderIndex ? true : undefined} onChange={(event) => set({ orderIndex: event.target.value.replace(/\D/g, '').slice(0, 6) })} />
        {errors.orderIndex ? <FieldError>{errors.orderIndex}</FieldError> : <small>Menor aparece antes no álbum.</small>}
      </label>
      <label className="collectible-piece-on is-wide"><input type="checkbox" checked={value.secret} onChange={(event) => set({ secret: event.target.checked })} />Secreta: título, descrição e arte ficam escondidos até o aluno ganhar</label>
    </div>
  </FormSection>;
}

interface RuleProps extends FieldsProps {
  /** Outras conquistas, para escolher a anterior (a própria fica de fora). */
  options: AchievementOption[];
  selfSlug: string | null;
  /** Já salva: avisa que mudar a regra só vale daqui para frente. */
  editing: boolean;
}

/** Meta só entre as métricas que a trilha mede, um número e, se quiser, uma conquista anterior. Sem expressão livre. */
export function AchievementRuleFields({ value, errors, onChange, options, selfSlug, editing }: RuleProps) {
  const set = (patch: Partial<AchievementForm>) => onChange({ ...value, ...patch });
  const spec = requirementSpec(value.requirementType);
  const choices = options.filter((option) => option.slug !== selfSlug);
  const prerequisite = choices.find((option) => option.slug === value.prerequisiteSlug) ?? null;
  return <FormSection title="Regra de desbloqueio" help="O aluno ganha a conquista quando atinge a meta, contada pelos mesmos números da trilha. Com conquista anterior, ele precisa ganhar aquela antes; ela tem de vir antes na ordem.">
    <div className="admin-form-grid collectible-form-grid">
      <label className="admin-console-setting-field"><span>Meta</span>
        <AppSelect aria-label="Meta" value={value.requirementType} onChange={(event) => set({ requirementType: event.target.value as AchievementRequirement })}>
          {REQUIREMENTS.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}
        </AppSelect>
      </label>
      <label className="admin-console-setting-field"><span>Quantidade</span>
        <AppInput inputMode="numeric" value={value.requirementValue} aria-invalid={errors.requirementValue ? true : undefined} onChange={(event) => set({ requirementValue: event.target.value.replace(/\D/g, '').slice(0, 7) })} />
        {errors.requirementValue ? <FieldError>{errors.requirementValue}</FieldError> : <small>De 1 a {spec.max.toLocaleString('pt-BR')} ({spec.unit}).</small>}
      </label>
      <label className="admin-console-setting-field is-wide"><span>Conquista anterior</span>
        <AppSelect aria-label="Conquista anterior" value={value.prerequisiteSlug} onChange={(event) => set({ prerequisiteSlug: event.target.value })}>
          <option value="">Nenhuma</option>
          {choices.map((option) => <option key={option.slug} value={option.slug}>{option.name} (ordem {option.orderIndex}{option.active ? '' : ', inativa'})</option>)}
        </AppSelect>
      </label>
    </div>
    <p className="collectible-rule-summary" aria-live="off">{ruleSentence(value.requirementType, value.requirementValue, prerequisite?.name ?? (value.prerequisiteSlug || null))}</p>
    <RulePreviewCount requirementType={value.requirementType} requirementValue={value.requirementValue} prerequisiteSlug={value.prerequisiteSlug} max={spec.max} />
    {editing && <p className="collectible-legacy-note">Mudar a regra vale daqui para frente: quem já ganhou continua com a conquista.</p>}
  </FormSection>;
}

/** Chaves Digitais pagas uma única vez, ao ganhar. */
export function AchievementRewardField({ value, errors, onChange, editing }: FieldsProps & { editing: boolean }) {
  return <FormSection title="Recompensa" help="Chaves Digitais que o aluno recebe uma única vez, no momento em que ganha a conquista.">
    <div className="admin-form-grid collectible-form-grid">
      <label className="admin-console-setting-field"><span>Chaves Digitais</span>
        <AppInput inputMode="numeric" value={value.rewardPrestige} aria-invalid={errors.rewardPrestige ? true : undefined} onChange={(event) => onChange({ ...value, rewardPrestige: event.target.value.replace(/\D/g, '').slice(0, 2) })} />
        {errors.rewardPrestige ? <FieldError>{errors.rewardPrestige}</FieldError> : <small>De 0 a {REWARD_MAX}.{editing ? ' Mudar não paga de novo quem já ganhou.' : ''}</small>}
      </label>
    </div>
  </FormSection>;
}
