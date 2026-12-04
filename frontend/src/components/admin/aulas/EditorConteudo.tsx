import { useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { FieldError } from '@/components/admin/collectibles/FormSection';
import { PAPEIS_ETAPA, TIPOS_BLOCO, type AulaDocumento, type BlocoAula, type EtapaAula, type PapelEtapa, type TipoBloco } from '@/lib/aulaDocumento/contrato';
import type { ErroDocumento } from '@/services/adminAulas';
import { BlocoEditor } from './BlocoEditor';
import { idsDoDocumento, LIMITES, mover, NOME_BLOCO, NOME_PAPEL, novaEtapa, novoBloco, novoId, remover, trocar } from './documentoEditor';

interface EditorConteudoProps {
  aulaId: number;
  documento: AulaDocumento;
  erros: ErroDocumento[];
  ativa: number;
  onAtiva: (indice: number) => void;
  onChange: (doc: AulaDocumento) => void;
}

const erroEm = (erros: ErroDocumento[], prefixo: string) => (campo: string) => erros.find((e) => e.caminho === `${prefixo}.${campo}`)?.mensagem;

function Trilha({ documento, ativa, onAtiva, onChange }: Omit<EditorConteudoProps, 'aulaId' | 'erros'>) {
  const [papel, setPapel] = useState<PapelEtapa>('livre');
  const etapas = documento.etapas;
  const setEtapas = (proximas: EtapaAula[], foco: number) => { onChange({ ...documento, etapas: proximas }); onAtiva(foco); };
  return <aside className="aula-trilha" aria-label="Etapas da aula">
    <ol>
      {etapas.map((etapa, i) => <li key={etapa.id} className={i === ativa ? 'is-ativa' : undefined}>
        <button type="button" className="aula-trilha-etapa" aria-current={i === ativa ? 'step' : undefined} onClick={() => onAtiva(i)}>
          <span className="aula-trilha-num">{i + 1}</span>
          <span><strong>{etapa.rotulo || 'Sem rótulo'}</strong><small>{NOME_PAPEL[etapa.papel]} · {etapa.blocos.length} {etapa.blocos.length === 1 ? 'bloco' : 'blocos'}</small></span>
        </button>
        {i === ativa && <div className="aula-ordem">
          <AppButton variant="ghost" size="sm" aria-label={`Subir etapa ${i + 1}`} disabled={i === 0} onClick={() => setEtapas(mover(etapas, i, i - 1), i - 1)}>↑</AppButton>
          <AppButton variant="ghost" size="sm" aria-label={`Descer etapa ${i + 1}`} disabled={i === etapas.length - 1} onClick={() => setEtapas(mover(etapas, i, i + 1), i + 1)}>↓</AppButton>
          <AppButton variant="ghost" size="sm" disabled={etapas.length <= 1} onClick={() => setEtapas(remover(etapas, i), Math.max(0, i - 1))}>Remover</AppButton>
        </div>}
      </li>)}
    </ol>
    <div className="aula-adicionar">
      <AppSelect aria-label="Tipo da nova etapa" value={papel} onChange={(e) => setPapel(e.target.value as PapelEtapa)}>
        {PAPEIS_ETAPA.map((p) => <option key={p} value={p}>{NOME_PAPEL[p]}</option>)}
      </AppSelect>
      <AppButton variant="secondary" size="control" disabled={etapas.length >= LIMITES.etapas}
        onClick={() => setEtapas([...etapas, novaEtapa(papel, idsDoDocumento(documento))], etapas.length)}>Adicionar etapa</AppButton>
    </div>
  </aside>;
}

function CartaoBloco({ aulaId, bloco, indice, total, erro, onChange, onMover, onRemover }: {
  aulaId: number; bloco: BlocoAula; indice: number; total: number; erro: ReturnType<typeof erroEm>;
  onChange: (b: BlocoAula) => void; onMover: (para: number) => void; onRemover: () => void;
}) {
  return <li className="aula-bloco">
    <header>
      <strong>Bloco {indice + 1} · {NOME_BLOCO[bloco.tipo]}</strong>
      <div className="aula-ordem">
        <AppButton variant="ghost" size="sm" aria-label={`Subir bloco ${indice + 1}`} disabled={indice === 0} onClick={() => onMover(indice - 1)}>↑</AppButton>
        <AppButton variant="ghost" size="sm" aria-label={`Descer bloco ${indice + 1}`} disabled={indice === total - 1} onClick={() => onMover(indice + 1)}>↓</AppButton>
        <AppButton variant="ghost" size="sm" aria-label={`Remover bloco ${indice + 1}`} onClick={onRemover}>Remover</AppButton>
      </div>
    </header>
    <div className="admin-form-grid collectible-form-grid">
      <BlocoEditor aulaId={aulaId} bloco={bloco} numero={indice + 1} erro={erro} onChange={onChange} />
    </div>
  </li>;
}

/** Etapas à esquerda; à direita, a etapa aberta com seus blocos na ordem em que o aluno vê. */
export function EditorConteudo({ aulaId, documento, erros, ativa, onAtiva, onChange }: EditorConteudoProps) {
  const [tipo, setTipo] = useState<TipoBloco>('texto');
  const indice = Math.min(ativa, documento.etapas.length - 1);
  const etapa = documento.etapas[indice];
  if (!etapa) return null;
  const prefixo = `etapas[${indice}]`;
  const erro = erroEm(erros, prefixo);
  const setEtapa = (proxima: EtapaAula) => onChange({ ...documento, etapas: trocar(documento.etapas, indice, proxima) });
  const setBlocos = (blocos: BlocoAula[]) => setEtapa({ ...etapa, blocos });
  const adicionar = () => setBlocos([...etapa.blocos, novoBloco(tipo, novoId(`${etapa.id}-${tipo}`, idsDoDocumento(documento)))]);

  return <div className="aula-conteudo">
    <Trilha documento={documento} ativa={indice} onAtiva={onAtiva} onChange={onChange} />
    <section className="admin-console-settings-card aula-etapa" aria-label={`Etapa ${indice + 1}`}>
      <div className="admin-form-grid collectible-form-grid">
        <label className="admin-console-setting-field"><span>Rótulo na trilha</span>
          <AppInput value={etapa.rotulo} maxLength={LIMITES.rotuloEtapa} aria-invalid={erro('rotulo') ? true : undefined} onChange={(e) => setEtapa({ ...etapa, rotulo: e.target.value })} />
          {erro('rotulo') ? <FieldError>{erro('rotulo')}</FieldError> : <small>Curto: aparece nos passos da aula.</small>}
        </label>
        <label className="admin-console-setting-field"><span>Papel</span>
          <AppSelect aria-label="Papel da etapa" value={etapa.papel} onChange={(e) => setEtapa({ ...etapa, papel: e.target.value as PapelEtapa })}>
            {PAPEIS_ETAPA.map((p) => <option key={p} value={p}>{NOME_PAPEL[p]}</option>)}
          </AppSelect>
        </label>
        <label className="admin-console-setting-field is-wide"><span>Título da etapa</span>
          <AppInput value={etapa.titulo} maxLength={LIMITES.tituloEtapa} aria-invalid={erro('titulo') ? true : undefined} onChange={(e) => setEtapa({ ...etapa, titulo: e.target.value })} />
          <FieldError>{erro('titulo')}</FieldError>
        </label>
      </div>
      <ol className="aula-blocos">
        {etapa.blocos.map((bloco, j) => <CartaoBloco key={bloco.id} aulaId={aulaId} bloco={bloco} indice={j} total={etapa.blocos.length}
          erro={erroEm(erros, `${prefixo}.blocos[${j}]`)}
          onChange={(b) => setBlocos(trocar(etapa.blocos, j, b))}
          onMover={(para) => setBlocos(mover(etapa.blocos, j, para))}
          onRemover={() => setBlocos(remover(etapa.blocos, j))} />)}
      </ol>
      {!etapa.blocos.length && <p className="aula-vazio">Esta etapa ainda não tem blocos.</p>}
      <div className="aula-adicionar">
        <AppSelect aria-label="Tipo do novo bloco" value={tipo} onChange={(e) => setTipo(e.target.value as TipoBloco)}>
          {TIPOS_BLOCO.map((t) => <option key={t} value={t}>{NOME_BLOCO[t]}</option>)}
        </AppSelect>
        <AppButton variant="secondary" size="control" disabled={etapa.blocos.length >= LIMITES.blocosPorEtapa} onClick={adicionar}>Adicionar bloco</AppButton>
      </div>
    </section>
  </div>;
}
