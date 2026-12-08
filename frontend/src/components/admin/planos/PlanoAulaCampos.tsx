import { useRef, useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { FieldError } from '@/components/admin/collectibles/FormSection';
import { uploadErrorText } from '@/components/admin/collectibles/ArtUploadField';
import { SeletorBncc } from '@/components/admin/bncc/SeletorBncc';
import type { HabilidadeBncc } from '@/services/bncc';
import type { Pagina } from '@/services/jogosAdmin';
import { enviarMaterialPlano, MATERIAL_ACEITO, PLANO_LIMITES as L, type MaterialPlano, type PassoRoteiro, type PlanoAulaDocumento } from '@/services/planosAula';

const AJUDA_TEXTO = 'Texto simples: deixe uma linha em branco entre parágrafos e comece a linha com "- " para fazer lista.';

/** Id no formato do backend (`a-z0-9-`), livre na lista. */
function idLivre(base: string, usados: ReadonlyArray<{ id: string }>): string {
  const ids = new Set(usados.map((u) => u.id));
  for (let n = usados.length + 1; ; n += 1) if (!ids.has(`${base}-${n}`)) return `${base}-${n}`;
}

function mover<T>(lista: T[], i: number, passo: -1 | 1): T[] {
  const proxima = [...lista];
  [proxima[i], proxima[i + passo]] = [proxima[i + passo], proxima[i]];
  return proxima;
}

interface CamposProps {
  moduloId: number;
  doc: PlanoAulaDocumento;
  bncc: HabilidadeBncc[];
  erros: Record<string, string>;
  onDoc: (doc: PlanoAulaDocumento) => void;
  onBncc: (lista: HabilidadeBncc[]) => void;
  /** Plano da turma: só os materiais que já existem (renomear ou tirar), sem enviar arquivo novo. */
  materiaisFixos?: boolean;
  ajudaBncc?: string;
  buscarBncc?: (busca: string, page: number) => Promise<Pagina<HabilidadeBncc>>;
}

function Passo({ passo, i, total, erros, onChange, onMover, onRemover }: {
  passo: PassoRoteiro; i: number; total: number; erros: Record<string, string>;
  onChange: (p: PassoRoteiro) => void; onMover: (passo: -1 | 1) => void; onRemover: () => void;
}) {
  const caminho = `roteiro[${i}]`;
  return <li className="aula-bloco">
    <header>
      <strong>Passo {i + 1}</strong>
      <span className="aula-ordem">
        <AppButton variant="ghost" size="sm" disabled={i === 0} onClick={() => onMover(-1)}>Subir</AppButton>
        <AppButton variant="ghost" size="sm" disabled={i === total - 1} onClick={() => onMover(1)}>Descer</AppButton>
        <AppButton variant="ghost" size="sm" onClick={onRemover}>Remover</AppButton>
      </span>
    </header>
    <div className="admin-form-grid collectible-form-grid">
      <label className="admin-console-setting-field"><span>Título do passo</span>
        <AppInput value={passo.titulo} maxLength={L.tituloPasso} aria-invalid={erros[`${caminho}.titulo`] ? true : undefined} onChange={(e) => onChange({ ...passo, titulo: e.target.value })} />
        <FieldError>{erros[`${caminho}.titulo`]}</FieldError>
      </label>
      <label className="admin-console-setting-field"><span>Tempo (minutos)</span>
        <input className="app-text-input" type="number" min={1} max={L.minutosMax} value={passo.minutos} onChange={(e) => onChange({ ...passo, minutos: Math.max(1, Math.min(L.minutosMax, Math.round(Number(e.target.value) || 1))) })} />
      </label>
      <label className="admin-console-setting-field is-wide"><span>O que fazer</span>
        <textarea className="app-text-input collectible-textarea" rows={4} maxLength={L.descricaoPasso} value={passo.descricao} aria-invalid={erros[`${caminho}.descricao`] ? true : undefined} onChange={(e) => onChange({ ...passo, descricao: e.target.value })} />
        <FieldError>{erros[`${caminho}.descricao`]}</FieldError>
      </label>
    </div>
  </li>;
}

function Material({ moduloId, material, i, erros, fixo, onChange, onRemover }: {
  moduloId: number; material: MaterialPlano; i: number; erros: Record<string, string>; fixo?: boolean; onChange: (m: MaterialPlano) => void; onRemover: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string>();
  const escolher = async (arquivo: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!arquivo) return;
    setEnviando(true);
    setErro(undefined);
    try {
      const chave = await enviarMaterialPlano(moduloId, arquivo);
      onChange({ ...material, arquivo: chave, nome: material.nome || arquivo.name.replace(/\.[^.]+$/, '').slice(0, L.nomeMaterial) });
    } catch (falha) { setErro(uploadErrorText(falha)); } finally { setEnviando(false); }
  };
  const caminho = `materiais[${i}]`;
  return <li className="plano-linha">
    <strong>Material {i + 1}</strong>
    <label className="admin-console-setting-field"><span>Nome</span>
      <AppInput value={material.nome} maxLength={L.nomeMaterial} aria-invalid={erros[`${caminho}.nome`] ? true : undefined} onChange={(e) => onChange({ ...material, nome: e.target.value })} />
      <FieldError>{erros[`${caminho}.nome`]}</FieldError>
    </label>
    {fixo ? <small className="plano-material-fixo">{material.arquivo?.endsWith('.pdf') ? 'PDF' : 'Imagem'} do plano da SecurePlay</small> : <div className="aula-midia">
      <div className="aula-midia-estado"><span className={material.arquivo ? 'is-ok' : 'is-vazio'}>{material.arquivo ? (material.arquivo.endsWith('.pdf') ? 'PDF enviado' : 'Imagem enviada') : 'Nenhum arquivo'}</span></div>
      <div className="aula-midia-acoes">
        <AppButton variant="ghost" size="control" aria-label={`${material.arquivo ? 'Trocar' : 'Enviar'} arquivo do material ${i + 1}`} disabled={enviando} onClick={() => input.current?.click()}>{enviando ? 'Enviando…' : material.arquivo ? 'Trocar arquivo' : 'Enviar arquivo'}</AppButton>
        <small>{MATERIAL_ACEITO.rotulo}</small>
      </div>
      <input ref={input} className="collectible-art-file" type="file" accept={Object.keys(MATERIAL_ACEITO.tipos).join(',')} tabIndex={-1} aria-hidden="true" onChange={(event) => void escolher(event.target.files?.[0])} />
    </div>}
    <FieldError>{erro ?? erros[`${caminho}.arquivo`]}</FieldError>
    <span className="aula-ordem"><AppButton variant="ghost" size="sm" onClick={onRemover}>Remover material</AppButton></span>
  </li>;
}

/** Campos do plano de aula: objetivo, roteiro com tempos, atividade offline, perguntas, material e BNCC. */
export function PlanoAulaCampos({ moduloId, doc, bncc, erros, onDoc, onBncc, materiaisFixos = false, ajudaBncc = 'Aparecem no plano que o professor imprime.', buscarBncc }: CamposProps) {
  const set = (patch: Partial<PlanoAulaDocumento>) => onDoc({ ...doc, ...patch });
  const total = doc.roteiro.reduce((soma, p) => soma + p.minutos, 0);
  return <>
    <section className="admin-console-settings-card" aria-label="Objetivo e atividade offline">
      <div className="admin-form-grid collectible-form-grid">
        <label className="admin-console-setting-field is-wide"><span>Objetivo da aula</span>
          <textarea className="app-text-input collectible-textarea" rows={2} maxLength={L.objetivo} value={doc.objetivo} aria-invalid={erros.objetivo ? true : undefined} onChange={(e) => set({ objetivo: e.target.value })} />
          <FieldError>{erros.objetivo}</FieldError>
        </label>
        <label className="admin-console-setting-field is-wide"><span>Atividade offline</span>
          <textarea className="app-text-input collectible-textarea" rows={5} maxLength={L.atividadeOffline} value={doc.atividade_offline} aria-invalid={erros.atividade_offline ? true : undefined} onChange={(e) => set({ atividade_offline: e.target.value })} />
          <small>{AJUDA_TEXTO}</small>
          <FieldError>{erros.atividade_offline}</FieldError>
        </label>
      </div>
    </section>
    <section className="admin-console-settings-card" aria-label="Roteiro">
      <p className="aula-status-linha"><strong>Roteiro</strong> · {doc.roteiro.length} {doc.roteiro.length === 1 ? 'passo' : 'passos'} · {total} min no total. {AJUDA_TEXTO}</p>
      <FieldError>{erros.roteiro}</FieldError>
      <ol className="aula-blocos">{doc.roteiro.map((passo, i) => <Passo key={passo.id} passo={passo} i={i} total={doc.roteiro.length} erros={erros}
        onChange={(p) => set({ roteiro: doc.roteiro.map((x, j) => (j === i ? p : x)) })}
        onMover={(passo) => set({ roteiro: mover(doc.roteiro, i, passo) })}
        onRemover={() => set({ roteiro: doc.roteiro.filter((_, j) => j !== i) })} />)}</ol>
      {doc.roteiro.length < L.passos && <div className="aula-adicionar"><AppButton variant="ghost" size="sm" onClick={() => set({ roteiro: [...doc.roteiro, { id: idLivre('passo', doc.roteiro), titulo: '', minutos: 10, descricao: '' }] })}>Adicionar passo</AppButton></div>}
    </section>
    <section className="admin-console-settings-card" aria-label="Perguntas para discussão">
      <p className="aula-status-linha"><strong>Perguntas para discussão</strong> · uma por linha, até {L.perguntas}.</p>
      <ol className="plano-linhas">{doc.perguntas.map((pergunta, i) => <li key={i} className="plano-linha">
        <strong>Pergunta {i + 1}</strong>
        <AppInput aria-label={`Pergunta ${i + 1}`} value={pergunta} maxLength={L.pergunta} aria-invalid={erros[`perguntas[${i}]`] ? true : undefined} onChange={(e) => set({ perguntas: doc.perguntas.map((x, j) => (j === i ? e.target.value : x)) })} />
        <span className="aula-ordem"><AppButton variant="ghost" size="sm" onClick={() => set({ perguntas: doc.perguntas.filter((_, j) => j !== i) })}>Remover</AppButton></span>
        <FieldError>{erros[`perguntas[${i}]`]}</FieldError>
      </li>)}</ol>
      {doc.perguntas.length < L.perguntas && <div className="aula-adicionar"><AppButton variant="ghost" size="sm" onClick={() => set({ perguntas: [...doc.perguntas, ''] })}>Adicionar pergunta</AppButton></div>}
    </section>
    {(!materiaisFixos || doc.materiais.length > 0) && <section className="admin-console-settings-card" aria-label="Material para imprimir">
      <p className="aula-status-linha"><strong>Material para imprimir</strong> · {materiaisFixos ? 'os arquivos do plano da SecurePlay; você pode renomear ou tirar.' : `até ${L.materiais} arquivos.`}</p>
      <ol className="plano-linhas">{doc.materiais.map((material, i) => <Material key={material.id} moduloId={moduloId} material={material} i={i} erros={erros} fixo={materiaisFixos}
        onChange={(m) => set({ materiais: doc.materiais.map((x, j) => (j === i ? m : x)) })}
        onRemover={() => set({ materiais: doc.materiais.filter((_, j) => j !== i) })} />)}</ol>
      {!materiaisFixos && doc.materiais.length < L.materiais && <div className="aula-adicionar"><AppButton variant="ghost" size="sm" onClick={() => set({ materiais: [...doc.materiais, { id: idLivre('material', doc.materiais), nome: '', arquivo: null }] })}>Adicionar material</AppButton></div>}
    </section>}
    <section className="admin-console-settings-card" aria-label="Habilidades da BNCC do plano">
      <SeletorBncc rotulo="Habilidades da BNCC" ajuda={ajudaBncc} selecionadas={bncc} onChange={onBncc} buscar={buscarBncc} />
      <FieldError>{erros.bncc}</FieldError>
    </section>
  </>;
}
