import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { AdminPageHeader } from '@/components/admin/AdminListLayout';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { FieldError } from '@/components/admin/collectibles/FormSection';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { useAdminUnsavedChanges } from '@/hooks/useAdminUnsavedChanges';
import { imprimirTrecho, mensagemDeErro } from '@/components/admin/turmas/turmaUi';
import type { HabilidadeBncc } from '@/services/bncc';
import {
  catalogoDosPlanos, criarPlano, duplicarPlano, habilidadesParaPlanos, NOME_TIPO, obterPlano, planoVazio, salvarPlano, TITULO_PLANO_MAX, vincularTurmas,
  type ModuloDoCatalogo, type PlanoAulaDocumento, type PlanoDetalhe, type TipoPlano,
} from '@/services/planosAula';
import { PlanoAulaCampos } from './PlanoAulaCampos';
import { PlanoAulaLeitura } from './PlanoAulaLeitura';
import { TurmasDoPlano } from './TurmasDoPlano';
import { planoIdDaRota, planoPath, planosPath } from './planosRotas';
import '@/components/admin/collectibles/collectibles.css';
import '@/components/admin/aulas/aulas.css';
import './planos.css';

const dataBr = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const numero = (valor: string | null) => (valor && /^[1-9]\d*$/.test(valor) ? Number(valor) : null);

export function errosDaResposta(error: unknown): Record<string, string> {
  if (!isAxiosError(error)) return {};
  const dados = error.response?.data as { erros?: unknown } | undefined;
  const lista = Array.isArray(dados?.erros) ? dados.erros as Array<{ caminho?: unknown; mensagem?: unknown }> : [];
  return Object.fromEntries(lista.filter((e) => typeof e?.caminho === 'string' && typeof e?.mensagem === 'string').map((e) => [e.caminho as string, e.mensagem as string]));
}

/** O que falta para salvar, conferido antes de enviar (o servidor confere de novo). */
function pendencias(titulo: string, doc: PlanoAulaDocumento, tipo: TipoPlano, aulaId: number | null): Record<string, string> {
  const erros: Record<string, string> = {};
  if (!titulo.trim()) erros.titulo = 'Dê um nome ao plano';
  if (tipo === 'aula' && !aulaId) erros.aula_id = 'Escolha a aula';
  if (!doc.objetivo.trim()) erros.objetivo = 'Escreva o objetivo';
  if (!doc.atividade_offline.trim()) erros.atividade_offline = 'Descreva a atividade offline';
  if (!doc.roteiro.length) erros.roteiro = 'Inclua ao menos um passo no roteiro';
  doc.roteiro.forEach((p, i) => { if (!p.titulo.trim()) erros[`roteiro[${i}].titulo`] = 'Dê um título ao passo'; });
  doc.perguntas.forEach((p, i) => { if (!p.trim()) erros[`perguntas[${i}]`] = 'Escreva a pergunta ou remova a linha'; });
  doc.materiais.forEach((m, i) => {
    if (!m.nome.trim()) erros[`materiais[${i}].nome`] = 'Dê um nome ao material';
    if (!m.arquivo) erros[`materiais[${i}].arquivo`] = 'Envie o arquivo do material';
  });
  return erros;
}

interface Inicio { tipo: TipoPlano; moduloId: number | null; aulaId: number | null; turmaId: number | null }

/** Escrever ou editar um plano da própria biblioteca. */
function EditorDoPlano({ plano, inicio, onSalvo }: { plano: PlanoDetalhe | null; inicio: Inicio; onSalvo: (id: number, aviso: string) => void }) {
  const navigate = useNavigate();
  const [tipoNovo, setTipoNovo] = useState<TipoPlano>(inicio.tipo);
  const tipo = plano?.tipo ?? tipoNovo;
  const [catalogo, setCatalogo] = useState<ModuloDoCatalogo[] | null>(plano ? [] : null);
  const [titulo, setTitulo] = useState(plano?.titulo ?? '');
  const [moduloId, setModuloId] = useState<number | null>(plano?.modulo.id ?? inicio.moduloId);
  const [aulaId, setAulaId] = useState<number | null>(plano?.aula?.id ?? inicio.aulaId);
  const [doc, setDoc] = useState<PlanoAulaDocumento>(plano?.documento ?? planoVazio());
  const [bncc, setBncc] = useState<HabilidadeBncc[]>(plano?.bncc ?? []);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [sujo, setSujo] = useState(false);
  const [previa, setPrevia] = useState(false);
  // Depois de salvar, a navegação para o plano salvo não pede confirmação de alterações pendentes.
  const salvo = useRef(false);

  useEffect(() => {
    if (plano) return;
    catalogoDosPlanos().then(setCatalogo, (e: unknown) => setAviso(mensagemDeErro(e, 'Não foi possível carregar os módulos.')));
  }, [plano]);

  const modulo = catalogo?.find((m) => m.id === moduloId) ?? null;
  // Sugestão de nome a partir do módulo ou da aula escolhida, enquanto o professor não escreveu um.
  const sugestao = plano ? '' : tipo === 'aula' ? modulo?.aulas.find((a) => a.id === aulaId)?.titulo ?? '' : modulo?.titulo ?? '';
  const mudou = () => { salvo.current = false; setSujo(true); setAviso(null); };

  const salvar = async (): Promise<boolean> => {
    const nome = titulo.trim() || sugestao;
    const faltando = pendencias(nome, doc, tipo, aulaId);
    if (!plano && !moduloId) faltando.modulo_id = 'Escolha o módulo';
    if (Object.keys(faltando).length || (!plano && !moduloId)) {
      setErros(faltando);
      setAviso('Complete os campos marcados antes de salvar.');
      return false;
    }
    setSalvando(true);
    setAviso(null);
    const documento = { ...doc, bncc: bncc.map((h) => h.id) };
    try {
      if (plano) {
        await salvarPlano(plano.id, { revisao: plano.revisao, titulo: nome, documento });
        setSujo(false);
        salvo.current = true;
        onSalvo(plano.id, 'Plano salvo. As turmas vinculadas já veem esta versão.');
        return true;
      }
      const criado = await criarPlano({ tipo, modulo_id: moduloId ?? 0, aula_id: tipo === 'aula' ? aulaId : null, titulo: nome, documento });
      setSujo(false);
      salvo.current = true;
      let texto = 'Plano criado. Escolha abaixo as turmas que vão usar este plano.';
      if (inicio.turmaId) {
        try { await vincularTurmas(criado.id, [inicio.turmaId]); texto = 'Plano criado e vinculado à turma.'; } catch (e) {
          texto = isAxiosError(e) && e.response?.status === 409 ? 'Plano criado. A turma já usa outro plano aqui: confira abaixo se quer trocar.' : 'Plano criado. Não foi possível vincular à turma: escolha abaixo.';
        }
      }
      onSalvo(criado.id, texto);
      return true;
    } catch (e) {
      setErros(errosDaResposta(e));
      setAviso(mensagemDeErro(e, 'Não foi possível salvar o plano.'));
      return false;
    } finally { setSalvando(false); }
  };

  const { prompt } = useAdminUnsavedChanges(sujo, salvar, false, () => salvo.current);
  if (!catalogo) return aviso ? <AdminFeedback variant="error">{aviso}</AdminFeedback> : <LoadingIndicator label="Carregando módulos" />;

  return <div className="plano-editor">
    <section className="admin-console-settings-card" aria-label="Sobre o plano">
      <p className="aula-status-linha">{plano ? `${NOME_TIPO[tipo]} · ${plano.aula ? `${plano.modulo.titulo} · ${plano.aula.titulo}` : plano.modulo.titulo}. ` : ''}Obrigatórios: nome, objetivo, atividade offline e pelo menos um passo do roteiro.</p>
      <div className="admin-form-grid collectible-form-grid">
        {!plano && <label className="admin-console-setting-field"><span>Tipo</span>
          <AppSelect value={tipo} onChange={(e) => { setTipoNovo(e.target.value === 'aula' ? 'aula' : 'modulo'); mudou(); }}>
            <option value="modulo">Plano de módulo (o módulo inteiro)</option>
            <option value="aula">Plano de aula (uma aula do módulo)</option>
          </AppSelect>
        </label>}
        {!plano && <label className="admin-console-setting-field"><span>Módulo</span>
          <AppSelect value={moduloId ? String(moduloId) : ''} aria-invalid={erros.modulo_id ? true : undefined} onChange={(e) => { setModuloId(numero(e.target.value)); setAulaId(null); mudou(); }}>
            <option value="">Escolha o módulo</option>
            {catalogo.map((m) => <option key={m.id} value={String(m.id)}>{m.titulo}</option>)}
          </AppSelect>
          <FieldError>{erros.modulo_id}</FieldError>
        </label>}
        {!plano && tipo === 'aula' && <label className="admin-console-setting-field"><span>Aula</span>
          <AppSelect value={aulaId ? String(aulaId) : ''} disabled={!modulo} aria-invalid={erros.aula_id ? true : undefined} onChange={(e) => { setAulaId(numero(e.target.value)); mudou(); }}>
            <option value="">{modulo ? 'Escolha a aula' : 'Escolha o módulo primeiro'}</option>
            {modulo?.aulas.map((a, i) => <option key={a.id} value={String(a.id)}>{`Aula ${i + 1} · ${a.titulo}`}</option>)}
          </AppSelect>
          <FieldError>{erros.aula_id}</FieldError>
        </label>}
        <label className="admin-console-setting-field is-wide"><span>Nome do plano</span>
          <AppInput value={titulo} placeholder={sugestao || undefined} maxLength={TITULO_PLANO_MAX} aria-invalid={erros.titulo ? true : undefined} onChange={(e) => { setTitulo(e.target.value); mudou(); }} />
          {!plano && sugestao && !titulo && <small>Se deixar em branco, o plano fica com o nome "{sugestao}".</small>}
          <FieldError>{erros.titulo}</FieldError>
        </label>
      </div>
    </section>
    {previa && <section className="admin-console-settings-card" aria-label="Prévia do plano">
      <PlanoAulaLeitura plano={{ ...doc, titulo: titulo.trim() || sugestao || NOME_TIPO[tipo], numero: null, selo: NOME_TIPO[tipo], duracao: doc.roteiro.reduce((s, p) => s + p.minutos, 0), bncc }} />
    </section>}
    <PlanoAulaCampos tipo={tipo} doc={doc} bncc={bncc} erros={erros} buscarBncc={habilidadesParaPlanos}
      onDoc={(proximo) => { setDoc(proximo); mudou(); }} onBncc={(lista) => { setBncc(lista); mudou(); }} />
    <div className="plano-rodape">
      {aviso && <AdminFeedback variant="error">{aviso}</AdminFeedback>}
      <div className="plano-rodape-acoes">
        <AppButton variant="ghost" disabled={salvando} onClick={() => navigate(planosPath(tipo))}>Voltar</AppButton>
        <AppButton variant="ghost" disabled={salvando} onClick={() => setPrevia((v) => !v)} aria-expanded={previa}>{previa ? 'Fechar prévia' : 'Ver prévia'}</AppButton>
        <AppButton disabled={salvando} onClick={() => void salvar()}>{salvando ? 'Salvando…' : plano ? 'Salvar plano' : 'Criar plano'}</AppButton>
      </div>
    </div>
    {prompt}
  </div>;
}

/** Plano de colega, aberto pela direção ou coordenação: só leitura, imprimir e duplicar. */
function LeituraDoPlano({ plano }: { plano: PlanoDetalhe }) {
  const navigate = useNavigate();
  const [aviso, setAviso] = useState<string | null>(null);
  const duplicar = async () => {
    try { const copia = await duplicarPlano(plano.id); navigate(planoPath(copia.id), { state: { aviso: 'Cópia criada na sua biblioteca. Ajuste o que precisar e vincule às suas turmas.' } }); } catch (e) { setAviso(mensagemDeErro(e, 'Não foi possível duplicar.')); }
  };
  return <section className="admin-console-settings-card plano-turma plano-pagina" aria-label="Plano">
    {aviso && <AdminFeedback variant="error">{aviso}</AdminFeedback>}
    <div className="plano-turma-acoes">
      <AppButton variant="secondary" size="sm" onClick={() => void duplicar()}>Duplicar para mim</AppButton>
      <AppButton variant="ghost" size="sm" onClick={() => imprimirTrecho('imprimindo-plano')}>Imprimir ou salvar em PDF</AppButton>
    </div>
    <p className="plano-turma-impressao">Impresso em {new Date().toLocaleDateString('pt-BR')}</p>
    <PlanoAulaLeitura plano={{ ...plano.leitura, titulo: plano.titulo, numero: null, duracao: plano.leitura.duracao_minutos,
      selo: `${NOME_TIPO[plano.tipo]} · ${plano.aula ? `${plano.modulo.titulo} · ${plano.aula.titulo}` : plano.modulo.titulo} · ${plano.autor?.nome ?? 'conta removida'} · ${dataBr(plano.updated_at)}` }} />
    <p className="aula-status-linha plano-turma-acoes">{plano.turmas.length ? `Usado em: ${plano.turmas.map((t) => t.nome).join(', ')}.` : 'Ainda não está em nenhuma turma.'}</p>
  </section>;
}

/**
 * /admin/planos/novo e /admin/planos/:id. Quem escreveu edita e escolhe as turmas; direção e coordenação
 * leem os planos da escola e podem duplicar. O backend confere tudo de novo.
 */
export function PlanoPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const id = planoIdDaRota(location.pathname);
  const busca = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const inicio: Inicio = useMemo(() => ({
    tipo: busca.get('tipo') === 'aula' ? 'aula' : 'modulo',
    moduloId: numero(busca.get('modulo')),
    aulaId: numero(busca.get('aula')),
    turmaId: numero(busca.get('turma')),
  }), [busca]);
  const [plano, setPlano] = useState<PlanoDetalhe | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>((location.state as { aviso?: string } | null)?.aviso ?? null);

  const carregar = useCallback(async () => {
    if (!id) return;
    try { setPlano(await obterPlano(id)); setErro(null); } catch (e) { setErro(mensagemDeErro(e, 'Não foi possível abrir o plano.')); }
  }, [id]);
  useEffect(() => { setPlano(null); void carregar(); }, [carregar]);
  useEffect(() => { setAviso((location.state as { aviso?: string } | null)?.aviso ?? null); }, [location.state]);
  useEffect(() => {
    if (plano && location.hash === '#turmas') document.getElementById('turmas-do-plano')?.scrollIntoView({ block: 'start' });
  }, [plano, location.hash]);

  const tipo = plano?.tipo ?? inicio.tipo;
  const voltar = <Link className="admin-console-back-link" to={planosPath(tipo)}>Planos</Link>;
  if (erro) return <section className="admin-console-unavailable" role="alert"><h1>Plano indisponível</h1><p>{erro}</p><Link to={planosPath('modulo')}>Voltar</Link></section>;
  if (id && !plano) return <LoadingIndicator layout="page" label="Carregando plano" />;

  const salvo = (novoId: number, texto: string) => {
    if (novoId === id) { setAviso(texto); void carregar(); window.scrollTo({ top: 0 }); return; }
    navigate(planoPath(novoId), { state: { aviso: texto } });
  };

  return <div className="admin-users-content">
    <AdminPageHeader title={plano ? plano.titulo : 'Novo plano'} action={voltar}
      description={plano && !plano.meu ? 'Plano de outra pessoa da escola: você pode ler, imprimir e duplicar para a sua biblioteca.' : 'Escreva o plano e depois escolha as turmas que vão usá-lo. Cada turma usa um plano por módulo e um por aula.'} />
    <div className="collectible-form-scroll plano-pagina-corpo">
      {aviso && <AdminFeedback variant="success">{aviso}</AdminFeedback>}
      {plano && !plano.meu ? <LeituraDoPlano plano={plano} /> : <>
        <EditorDoPlano key={plano ? `${plano.id}:${plano.revisao}` : 'novo'} plano={plano} inicio={inicio} onSalvo={salvo} />
        {plano && <TurmasDoPlano planoId={plano.id} onMudou={() => void carregar()} />}
      </>}
    </div>
  </div>;
}
