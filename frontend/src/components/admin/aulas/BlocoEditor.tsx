import { AppInput } from '@/components/ui/forms/AppInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { FieldError } from '@/components/admin/collectibles/FormSection';
import { EXPRESSOES_PERSONAGEM, type BlocoAula, type ExpressaoPersonagem, type PaginaQuadrinho } from '@/lib/aulaDocumento/contrato';
import { LIMITES, mover, remover, trocar } from './documentoEditor';
import { MidiaCampo } from './MidiaCampo';

const NOME_EXPRESSAO: Record<ExpressaoPersonagem, string> = {
  open: 'Neutro', happy: 'Feliz', wink: 'Piscando', surprised: 'Surpreso', curious: 'Curioso', startled: 'Assustado', playful: 'Brincalhão',
};

export type ErroDoCampo = (campo: string) => string | undefined;

interface BlocoEditorProps {
  aulaId: number;
  bloco: BlocoAula;
  numero: number;
  erro: ErroDoCampo;
  onChange: (bloco: BlocoAula) => void;
}

function Texto({ rotulo, valor, max, linhas = 2, erro, ajuda, onChange }: { rotulo: string; valor: string; max: number; linhas?: number; erro?: string; ajuda?: string; onChange: (v: string) => void }) {
  return <label className="admin-console-setting-field is-wide"><span>{rotulo}</span>
    <textarea className="app-text-input collectible-textarea" rows={linhas} maxLength={max} value={valor} aria-invalid={erro ? true : undefined} onChange={(e) => onChange(e.target.value)} />
    {erro ? <FieldError>{erro}</FieldError> : <small>{ajuda ? `${ajuda} ` : ''}{valor.length}/{max}</small>}
  </label>;
}

function Linha({ rotulo, valor, max, erro, onChange }: { rotulo: string; valor: string; max: number; erro?: string; onChange: (v: string) => void }) {
  return <label className="admin-console-setting-field"><span>{rotulo}</span>
    <AppInput value={valor} maxLength={max} aria-invalid={erro ? true : undefined} onChange={(e) => onChange(e.target.value)} />
    <FieldError>{erro}</FieldError>
  </label>;
}

function Paginas({ aulaId, paginas, numero, erro, onChange }: { aulaId: number; paginas: PaginaQuadrinho[]; numero: number; erro: ErroDoCampo; onChange: (p: PaginaQuadrinho[]) => void }) {
  return <div className="is-wide aula-paginas">
    <ol>
      {paginas.map((pagina, k) => <li key={k} className="aula-pagina">
        <strong>Página {k + 1}</strong>
        <MidiaCampo aulaId={aulaId} tipo="imagem" chave={pagina.arquivo} nome={`página ${k + 1} do bloco ${numero}`} onEnviado={(chave) => onChange(trocar(paginas, k, { ...pagina, arquivo: chave }))} />
        <Linha rotulo="Texto alternativo" valor={pagina.alt} max={LIMITES.textoAlternativo} erro={erro(`paginas[${k}].alt`) ?? erro(`paginas[${k}].arquivo`)} onChange={(alt) => onChange(trocar(paginas, k, { ...pagina, alt }))} />
        <div className="aula-ordem">
          <AppButton variant="ghost" size="sm" aria-label={`Subir página ${k + 1}`} disabled={k === 0} onClick={() => onChange(mover(paginas, k, k - 1))}>↑</AppButton>
          <AppButton variant="ghost" size="sm" aria-label={`Descer página ${k + 1}`} disabled={k === paginas.length - 1} onClick={() => onChange(mover(paginas, k, k + 1))}>↓</AppButton>
          <AppButton variant="ghost" size="sm" onClick={() => onChange(remover(paginas, k))}>Remover</AppButton>
        </div>
      </li>)}
    </ol>
    <FieldError>{erro('paginas')}</FieldError>
    <AppButton variant="secondary" size="sm" disabled={paginas.length >= LIMITES.paginasQuadrinho} onClick={() => onChange([...paginas, { arquivo: null, alt: '' }])}>Adicionar página</AppButton>
  </div>;
}

/** Campos de um bloco, pelo tipo. Todo texto é puro: o player nunca interpreta HTML. */
export function BlocoEditor({ aulaId, bloco, numero, erro, onChange }: BlocoEditorProps) {
  switch (bloco.tipo) {
    case 'texto':
      return <Texto rotulo="Texto" valor={bloco.texto} max={LIMITES.texto} linhas={6} erro={erro('texto')}
        ajuda="Linha em branco separa parágrafos; “- ” no começo vira lista; **negrito** e *itálico*." onChange={(texto) => onChange({ ...bloco, texto })} />;
    case 'objetivo':
    case 'alerta':
    case 'pergunta':
      return <Texto rotulo="Frase" valor={bloco.texto} max={LIMITES.frase} erro={erro('texto')} onChange={(texto) => onChange({ ...bloco, texto })} />;
    case 'imagem':
      return <>
        <div className="is-wide"><MidiaCampo aulaId={aulaId} tipo="imagem" chave={bloco.arquivo} nome={`imagem do bloco ${numero}`} onEnviado={(arquivo) => onChange({ ...bloco, arquivo })} /><FieldError>{erro('arquivo')}</FieldError></div>
        <Linha rotulo="Texto alternativo" valor={bloco.alt} max={LIMITES.textoAlternativo} erro={erro('alt')} onChange={(alt) => onChange({ ...bloco, alt })} />
        <Linha rotulo="Legenda (opcional)" valor={bloco.legenda} max={LIMITES.legenda} erro={erro('legenda')} onChange={(legenda) => onChange({ ...bloco, legenda })} />
      </>;
    case 'quadrinho':
      return <Paginas aulaId={aulaId} paginas={bloco.paginas} numero={numero} erro={erro} onChange={(paginas) => onChange({ ...bloco, paginas })} />;
    case 'video':
      return <>
        <div className="is-wide"><MidiaCampo aulaId={aulaId} tipo="video" chave={bloco.arquivo} nome={`vídeo do bloco ${numero}`}
          onEnviado={(arquivo, duracao) => onChange({ ...bloco, arquivo, duracao_s: duracao ? Math.min(duracao, LIMITES.videoDuracaoMaxS) : bloco.duracao_s })} /><FieldError>{erro('arquivo')}</FieldError></div>
        <label className="admin-console-setting-field"><span>Duração (segundos)</span>
          <input className="app-text-input" type="number" min={0} max={LIMITES.videoDuracaoMaxS} value={bloco.duracao_s} aria-invalid={erro('duracao_s') ? true : undefined}
            onChange={(e) => onChange({ ...bloco, duracao_s: Math.max(0, Math.min(LIMITES.videoDuracaoMaxS, Math.round(Number(e.target.value) || 0))) })} />
          {erro('duracao_s') ? <FieldError>{erro('duracao_s')}</FieldError> : <small>Preenchida sozinha ao enviar o vídeo.</small>}
        </label>
        <Linha rotulo="Legenda (opcional)" valor={bloco.legenda} max={LIMITES.legenda} erro={erro('legenda')} onChange={(legenda) => onChange({ ...bloco, legenda })} />
        <label className="aula-check is-wide">
          <input type="checkbox" checked={bloco.obrigatorio} onChange={(e) => onChange({ ...bloco, obrigatorio: e.target.checked })} />
          <span>Obrigatório: a próxima etapa só libera depois de 90% do vídeo assistido.</span>
        </label>
      </>;
    case 'personagem':
      return <>
        <label className="admin-console-setting-field"><span>Expressão</span>
          <AppSelect aria-label="Expressão do personagem" value={bloco.expressao} onChange={(e) => onChange({ ...bloco, expressao: e.target.value as ExpressaoPersonagem })}>
            {EXPRESSOES_PERSONAGEM.map((exp) => <option key={exp} value={exp}>{NOME_EXPRESSAO[exp]}</option>)}
          </AppSelect>
        </label>
        <Texto rotulo="Fala" valor={bloco.fala} max={LIMITES.fala} erro={erro('fala')} onChange={(fala) => onChange({ ...bloco, fala })} />
      </>;
  }
}
