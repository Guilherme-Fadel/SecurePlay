import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { uploadErrorText } from '@/components/admin/collectibles/ArtUploadField';
import { FieldError, FormSection } from '@/components/admin/collectibles/FormSection';
import { ACHIEVEMENT_GALLERY, achievementGalleryArt } from '@/lib/staticArtwork';
import { uploadCollectibleArt } from '@/services/adminCollectibles';

interface AchievementArtFieldProps {
  art: string | null;
  artUrl: string | null;
  error?: string;
  onChange: (art: string | null, artUrl: string | null) => void;
}

const label = (key: string) => key.replace(/-/g, ' ');

/**
 * Arte do selo: uma das artes prontas do álbum ou um selo enviado pelo mesmo envio dos colecionáveis
 * (PNG ou SVG quadrado de 384×384 px ou o dobro, até 200 KB; o backend confere o formato ao salvar).
 */
export function AchievementArtField({ art, artUrl, error, onChange }: AchievementArtFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const uploaded = art !== null && !art.startsWith('galeria:');

  const pick = async (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    setBusy(true); setFailure(undefined);
    try {
      const sent = await uploadCollectibleArt(file);
      onChange(sent.artKey, sent.artUrl);
    } catch (problem) {
      setFailure(uploadErrorText(problem));
    } finally { setBusy(false); }
  };

  return <FormSection title="Arte" help="Escolha uma das artes do álbum ou envie um selo próprio. Sem arte escolhida, a figurinha usa a arte padrão dela ou o ícone da coleção.">
    <div className="achievement-art-gallery" role="radiogroup" aria-label="Artes prontas">
      {ACHIEVEMENT_GALLERY.map((key) => {
        const value = `galeria:${key}`;
        const source = achievementGalleryArt(key);
        return <label key={key} className={art === value ? 'is-chosen' : undefined} title={label(key)}>
          <input type="radio" name="achievement-art" checked={art === value} onChange={() => onChange(value, null)} aria-label={`Arte ${label(key)}`} />
          {source && <img src={source} alt="" />}
        </label>;
      })}
      {uploaded && <label className="is-chosen">
        <input type="radio" name="achievement-art" checked readOnly aria-label="Arte enviada" />
        {artUrl ? <img src={artUrl} alt="" /> : <span>Arte enviada</span>}
      </label>}
    </div>
    <div className="achievement-art-actions">
      <AppButton variant="ghost" size="control" icon={<Upload size={16} aria-hidden="true" />} disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Enviando…' : 'Enviar arte'}</AppButton>
      {art !== null && <AppButton variant="ghost" size="control" onClick={() => onChange(null, null)}>Sem arte</AppButton>}
      <small>PNG ou SVG quadrado de 384×384 px (ou o dobro), até 200 KB.</small>
    </div>
    <input ref={input} className="collectible-art-file" type="file" accept=".png,.svg,image/png,image/svg+xml" tabIndex={-1} aria-hidden="true" onChange={(event) => void pick(event.target.files?.[0])} />
    <FieldError>{failure ?? error}</FieldError>
  </FormSection>;
}
