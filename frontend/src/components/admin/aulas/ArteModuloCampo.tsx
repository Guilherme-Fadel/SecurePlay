import { useRef, useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { uploadErrorText } from '@/components/admin/collectibles/ArtUploadField';
import { FieldError } from '@/components/admin/collectibles/FormSection';
import { MODULE_ART_GALLERY, moduleGalleryArt } from '@/lib/staticArtwork';
import { urlSegura } from '@/lib/aulaDocumento/urlSegura';
import { ARTE_MODULO_ROTULO, enviarArteModulo } from '@/services/adminAulas';

interface ArteModuloCampoProps {
  /** Sem id (módulo novo) só dá para escolher da galeria. */
  moduloId: number | null;
  arte: string | null;
  arteUrl: string | null;
  erro?: string;
  onChange: (arte: string | null, previa: string | null) => void;
}

/** Arte do módulo: uma das artes prontas ou uma imagem enviada para o bucket deste módulo. */
export function ArteModuloCampo({ moduloId, arte, arteUrl, erro, onChange }: ArteModuloCampoProps) {
  const input = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<string>();
  const enviada = arte !== null && !arte.startsWith('galeria:');
  const previaEnviada = enviada ? (arteUrl?.startsWith('blob:') ? arteUrl : urlSegura(arteUrl)) : null;

  const escolher = async (arquivo: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!arquivo || moduloId === null) return;
    setEnviando(true);
    setFalha(undefined);
    try {
      const chave = await enviarArteModulo(moduloId, arquivo);
      onChange(chave, URL.createObjectURL(arquivo));
    } catch (e) {
      setFalha(uploadErrorText(e));
    } finally {
      setEnviando(false);
    }
  };

  return <fieldset className="modulo-arte is-wide">
    <legend>Arte do módulo</legend>
    <div className="modulo-arte-galeria" role="radiogroup" aria-label="Artes prontas">
      {MODULE_ART_GALLERY.map((chave) => {
        const valor = `galeria:${chave}`;
        const src = moduleGalleryArt(chave);
        return <label key={chave} className={arte === valor ? 'is-escolhida' : undefined}>
          <input type="radio" name="arte-modulo" checked={arte === valor} onChange={() => onChange(valor, null)} aria-label={`Arte ${chave.replace('module-', '').replace('icon-', '')}`} />
          {src && <img src={src} alt="" />}
        </label>;
      })}
      {enviada && <label className="is-escolhida">
        <input type="radio" name="arte-modulo" checked readOnly aria-label="Arte enviada" />
        {previaEnviada ? <img src={previaEnviada} alt="" /> : <span>Arte enviada</span>}
      </label>}
    </div>
    <div className="aula-adicionar">
      {moduloId !== null
        ? <><AppButton variant="ghost" size="control" disabled={enviando} onClick={() => input.current?.click()}>{enviando ? 'Enviando…' : 'Enviar outra arte'}</AppButton><small>{ARTE_MODULO_ROTULO}</small></>
        : <small>Para enviar uma arte própria, crie o módulo primeiro.</small>}
      {arte !== null && <AppButton variant="ghost" size="control" onClick={() => onChange(null, null)}>Sem arte</AppButton>}
    </div>
    <input ref={input} className="collectible-art-file" type="file" accept="image/png,image/jpeg,image/webp" tabIndex={-1} aria-hidden="true" onChange={(e) => void escolher(e.target.files?.[0])} />
    <FieldError>{falha ?? erro}</FieldError>
  </fieldset>;
}
