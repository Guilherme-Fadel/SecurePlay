import { useEffect, useRef, useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { uploadErrorText } from '@/components/admin/collectibles/ArtUploadField';
import { FieldError } from '@/components/admin/collectibles/FormSection';
import { enviarMidia, MIDIA_ACEITA, type TipoMidia } from '@/services/adminAulas';

/** Duração do vídeo lida no navegador, antes do envio, para preencher o bloco. */
function lerDuracao(arquivo: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(arquivo);
    const video = document.createElement('video');
    const fim = (valor: number | null) => { URL.revokeObjectURL(url); resolve(valor); };
    video.preload = 'metadata';
    video.onloadedmetadata = () => fim(Number.isFinite(video.duration) ? Math.round(video.duration) : null);
    video.onerror = () => fim(null);
    video.src = url;
  });
}

interface MidiaCampoProps {
  aulaId: number;
  tipo: TipoMidia;
  chave: string | null;
  /** Nome do campo para o leitor de tela ("imagem do bloco 2"). */
  nome: string;
  onEnviado: (chave: string, duracaoS: number | null) => void;
}

/** Envio de imagem ou vídeo da aula: o arquivo vai direto ao bucket e o bloco guarda só a chave. */
export function MidiaCampo({ aulaId, tipo, chave, nome, onEnviado }: MidiaCampoProps) {
  const input = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string>();
  const [previa, setPrevia] = useState<string | null>(null);
  useEffect(() => () => { if (previa) URL.revokeObjectURL(previa); }, [previa]);

  const escolher = async (arquivo: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!arquivo) return;
    setEnviando(true);
    setErro(undefined);
    try {
      const duracao = tipo === 'video' ? await lerDuracao(arquivo) : null;
      const nova = await enviarMidia(aulaId, tipo, arquivo);
      if (tipo === 'imagem') setPrevia(URL.createObjectURL(arquivo));
      onEnviado(nova, duracao);
    } catch (falha) {
      setErro(uploadErrorText(falha));
    } finally {
      setEnviando(false);
    }
  };

  const regra = MIDIA_ACEITA[tipo];
  const rotulo = tipo === 'video' ? 'vídeo' : 'imagem';
  return <div className="aula-midia">
    <div className="aula-midia-estado">
      {previa
        ? <img src={previa} alt="" />
        : <span className={chave ? 'is-ok' : 'is-vazio'}>{chave ? `${tipo === 'video' ? 'Vídeo' : 'Imagem'} enviado${tipo === 'video' ? '' : 'a'}` : `Nenhum${tipo === 'video' ? '' : 'a'} ${rotulo}`}</span>}
    </div>
    <div className="aula-midia-acoes">
      <AppButton variant="ghost" size="control" aria-label={`${chave ? 'Trocar' : 'Enviar'} ${nome}`} disabled={enviando} onClick={() => input.current?.click()}>
        {enviando ? 'Enviando…' : chave ? `Trocar ${rotulo}` : `Enviar ${rotulo}`}
      </AppButton>
      <small>{regra.rotulo}</small>
    </div>
    <input ref={input} className="collectible-art-file" type="file" accept={regra.tipos.join(',')} tabIndex={-1} aria-hidden="true" onChange={(event) => void escolher(event.target.files?.[0])} />
    <FieldError>{erro}</FieldError>
  </div>;
}
