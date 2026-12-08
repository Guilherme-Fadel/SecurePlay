import { useCallback, useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { useAdminUnsavedChanges } from '@/hooks/useAdminUnsavedChanges';
import { mensagemDeErro } from '@/components/admin/turmas/turmaUi';
import type { HabilidadeBncc } from '@/services/bncc';
import type { ErroDocumento } from '@/services/adminAulas';
import { descartarPlanoRascunho, obterPlanoAdmin, planoVazio, publicarPlano, salvarPlanoRascunho, type PlanoAulaAdmin, type PlanoAulaDocumento } from '@/services/planosAula';
import { PlanoAulaCampos } from './PlanoAulaCampos';
import { PlanoAulaLeitura } from './PlanoAulaLeitura';
import './planos.css';

const dataBr = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

function errosDaResposta(error: unknown): ErroDocumento[] {
  if (!isAxiosError(error)) return [];
  const dados = error.response?.data as { erros?: unknown; pendencias?: unknown } | undefined;
  const lista = Array.isArray(dados?.erros) ? dados.erros : Array.isArray(dados?.pendencias) ? dados.pendencias : [];
  return lista.filter((e): e is ErroDocumento => typeof e?.caminho === 'string' && typeof e?.mensagem === 'string');
}

/** Ponto de partida do formulário: o rascunho, senão uma cópia do publicado, senão um plano vazio. */
function inicial(dados: PlanoAulaAdmin) {
  if (dados.rascunho) return { doc: dados.rascunho.documento, bncc: dados.rascunho.bncc, revisao: dados.rascunho.revisao, pendencias: dados.rascunho.pendencias };
  if (dados.publicada) return { doc: dados.publicada.documento, bncc: dados.publicada.bncc, revisao: 0, pendencias: [] };
  return { doc: planoVazio(), bncc: [] as HabilidadeBncc[], revisao: 0, pendencias: [] };
}

/**
 * Aba "Plano de aula" do módulo (P6, só `platform_admin`): o plano que o professor lê e imprime na turma.
 * Salva como rascunho e publica como as aulas; a turma só vê a versão publicada.
 */
export function PlanoAulaEditor({ moduloId }: { moduloId: number }) {
  const [dados, setDados] = useState<PlanoAulaAdmin | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [doc, setDoc] = useState<PlanoAulaDocumento>(planoVazio);
  const [bncc, setBncc] = useState<HabilidadeBncc[]>([]);
  const [revisao, setRevisao] = useState(0);
  const [pendencias, setPendencias] = useState<ErroDocumento[]>([]);
  const [sujo, setSujo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string; conflito?: boolean } | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [previa, setPrevia] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const novo = await obterPlanoAdmin(moduloId);
      const base = inicial(novo);
      setDados(novo);
      setDoc(base.doc);
      setBncc(base.bncc);
      setRevisao(base.revisao);
      setPendencias(base.pendencias);
      setSujo(false);
      setErros({});
      setErroCarga(null);
    } catch (e) { setErroCarga(mensagemDeErro(e, 'Não foi possível abrir o plano de aula.')); }
  }, [moduloId]);
  useEffect(() => { void carregar(); }, [carregar]);

  const falhou = (e: unknown, padrao: string) => {
    setErros(Object.fromEntries(errosDaResposta(e).map((x) => [x.caminho, x.mensagem])));
    setAviso({ erro: true, texto: mensagemDeErro(e, padrao), conflito: isAxiosError(e) && e.response?.status === 409 });
  };

  const salvar = async (): Promise<boolean> => {
    setOcupado(true);
    setAviso(null);
    try {
      const salvo = await salvarPlanoRascunho(moduloId, revisao, { ...doc, bncc: bncc.map((h) => h.id) });
      setRevisao(salvo.revisao);
      setPendencias(salvo.pendencias);
      setSujo(false);
      setErros({});
      setDados((d) => (d && !d.rascunho ? { ...d, rascunho: { revisao: salvo.revisao, documento: doc, updated_at: salvo.updated_at, pendencias: salvo.pendencias, bncc } } : d));
      setAviso({ erro: false, texto: 'Rascunho salvo. A turma continua vendo a versão publicada até você publicar.' });
      return true;
    } catch (e) { falhou(e, 'Não foi possível salvar o rascunho.'); return false; } finally { setOcupado(false); }
  };

  const publicar = async () => {
    setOcupado(true);
    setAviso(null);
    try {
      const { numero } = await publicarPlano(moduloId, revisao);
      await carregar();
      setAviso({ erro: false, texto: `Versão ${numero} publicada. Professores, coordenação e direção já veem o plano na jornada da turma.` });
    } catch (e) { falhou(e, 'Não foi possível publicar.'); } finally { setOcupado(false); }
  };

  const descartar = async () => {
    if (!window.confirm('Descartar o rascunho? As alterações não publicadas serão perdidas.')) return;
    setOcupado(true);
    try { await descartarPlanoRascunho(moduloId); await carregar(); setAviso({ erro: false, texto: 'Rascunho descartado.' }); } catch (e) { falhou(e, 'Não foi possível descartar.'); } finally { setOcupado(false); }
  };

  const { prompt } = useAdminUnsavedChanges(sujo, salvar, ocupado);
  if (erroCarga) return <AdminFeedback variant="error">{erroCarga} <button type="button" className="aula-link" onClick={() => void carregar()}>Tentar novamente</button></AdminFeedback>;
  if (!dados) return <LoadingIndicator label="Carregando plano de aula" />;

  const temRascunho = Boolean(dados.rascunho) || revisao > 0;
  const podePublicar = temRascunho && !sujo && pendencias.length === 0;
  const editar = (proximo: PlanoAulaDocumento) => { setDoc(proximo); setSujo(true); setAviso(null); };

  return <div className="plano-editor">
    <section className="admin-console-settings-card" aria-label="Situação do plano">
      <p className="aula-status-linha">{dados.publicada ? `No ar: versão ${dados.publicada.numero}, publicada em ${dataBr(dados.publicada.publicado_em)}.` : 'Ainda sem versão publicada: a turma não vê plano deste módulo.'}{temRascunho ? ' Há um rascunho com alterações não publicadas.' : ''}</p>
      {aviso && <AdminFeedback variant={aviso.erro ? 'error' : 'success'}>{aviso.texto}{aviso.conflito && <> <button type="button" className="aula-link" onClick={() => void carregar()}>Recarregar</button></>}</AdminFeedback>}
      {pendencias.length > 0 && !sujo && <ul className="aula-pendencias" aria-label="Pendências para publicar">{pendencias.map((p) => <li key={p.caminho}><button type="button" onClick={() => document.querySelector<HTMLElement>('.plano-editor [aria-invalid="true"], .plano-editor textarea')?.focus()}><strong>Para publicar</strong><span>{p.mensagem}</span></button></li>)}</ul>}
      <div className="aula-adicionar">
        <AppButton variant="ghost" disabled={ocupado || !sujo} onClick={() => void salvar()}>{ocupado ? 'Aguarde…' : 'Salvar rascunho'}</AppButton>
        <AppButton disabled={ocupado || !podePublicar} onClick={() => void publicar()}>Publicar</AppButton>
        <AppButton variant="ghost" disabled={ocupado} onClick={() => setPrevia((v) => !v)} aria-expanded={previa}>{previa ? 'Fechar prévia' : 'Ver prévia'}</AppButton>
        {temRascunho && <AppButton variant="ghost" disabled={ocupado} onClick={() => void descartar()}>Descartar rascunho</AppButton>}
        {sujo && <small>Salve o rascunho antes de publicar.</small>}
      </div>
    </section>
    {previa && <section className="admin-console-settings-card" aria-label="Prévia do plano">
      <PlanoAulaLeitura plano={{ ...doc, titulo: dados.modulo.titulo, numero: null, duracao: doc.roteiro.reduce((s, p) => s + p.minutos, 0), bncc }} />
    </section>}
    <PlanoAulaCampos moduloId={moduloId} doc={doc} bncc={bncc} erros={erros} onDoc={editar} onBncc={(lista) => { setBncc(lista); setSujo(true); setAviso(null); }} />
    {prompt}
  </div>;
}
