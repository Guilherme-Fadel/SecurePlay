import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AdminPageHeader } from '@/components/admin/AdminListLayout';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { useAdminUnsavedChanges } from '@/hooks/useAdminUnsavedChanges';
import { mensagemDeErro } from '@/components/admin/turmas/turmaUi';
import { restaurarVersao } from '@/services/adminAulas';
import { EditorConteudo } from './EditorConteudo';
import { EditorDados } from './EditorDados';
import { SeletorBncc } from '@/components/admin/bncc/SeletorBncc';
import { EditorPublicar } from './EditorPublicar';
import { EditorQuiz } from './EditorQuiz';
import { aulaPath, moduloPath, MODULOS_PATH, PASSOS, type PassoEditor } from './aulasRotas';
import { useRascunhoAula, type EstadoSalvamento } from './useRascunhoAula';

const TEXTO_ESTADO: Record<EstadoSalvamento, string> = {
  salvo: 'Rascunho salvo',
  pendente: 'Alterações não salvas',
  salvando: 'Salvando…',
  erro: 'Não foi possível salvar',
  conflito: 'Alterada em outra aba',
};

function SemRascunho({ aulaId, numero, onAberto }: { aulaId: number; numero: number | null; onAberto: () => Promise<void> }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  if (numero === null) return <section className="admin-console-unavailable" role="status"><h1>Aula sem conteúdo em blocos</h1><p>Esta aula ainda está no formato antigo. Ela passa para o construtor na migração das aulas.</p></section>;
  return <section className="admin-console-settings-card" role="status">
    <p>Esta aula está no ar sem rascunho aberto. Para editar, abra um rascunho a partir da versão {numero}; os alunos continuam vendo a versão atual até você publicar.</p>
    {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
    <div className="aula-adicionar"><AppButton disabled={ocupado} onClick={() => {
      setOcupado(true);
      void restaurarVersao(aulaId, numero).then(onAberto, (e: unknown) => setErro(mensagemDeErro(e, 'Não foi possível abrir o rascunho.'))).finally(() => setOcupado(false));
    }}>{ocupado ? 'Abrindo…' : 'Abrir rascunho'}</AppButton></div>
  </section>;
}

/** Editor de uma aula em quatro passos: dados, conteúdo, quiz e revisar e publicar. */
export function AulaEditorPage({ aulaId, passo }: { aulaId: number; passo: PassoEditor }) {
  const navigate = useNavigate();
  const rascunho = useRascunhoAula(aulaId);
  const { detalhe, documento, estado, mensagem, erros } = rascunho;
  const [etapaAtiva, setEtapaAtiva] = useState(0);
  const [dadosSujos, setDadosSujos] = useState(false);
  const sujo = dadosSujos || (estado !== 'salvo' && estado !== 'conflito');
  const { prompt } = useAdminUnsavedChanges(sujo, dadosSujos ? undefined : rascunho.salvarAgora, estado === 'salvando',
    (destino) => !dadosSujos && destino.pathname.startsWith(`/admin/aulas/${aulaId}/`));

  if (rascunho.carregando && !detalhe) return <LoadingIndicator layout="page" label="Carregando aula" />;
  if (!detalhe) return <section className="admin-console-unavailable" role="alert"><h1>Aula indisponível</h1><p>{rascunho.erroCarga}</p><button type="button" onClick={() => void rascunho.recarregar()}>Tentar novamente</button><Link to={MODULOS_PATH}>Voltar</Link></section>;

  const irPara = (etapa: number | null) => {
    if (etapa !== null) setEtapaAtiva(etapa);
    navigate(aulaPath(aulaId, etapa === null ? 'quiz' : 'conteudo'));
  };
  const precisaDocumento = passo === 'conteudo' || passo === 'quiz';

  return <div className="admin-users-content aula-editor">
    <AdminPageHeader title={detalhe.aula.title} description="Monte a aula em etapas e blocos. O rascunho é salvo sozinho; os alunos só veem o que você publicar."
      action={<div className="aula-editor-acoes">
        {documento && <span className={`aula-salvamento is-${estado}`} role="status">{TEXTO_ESTADO[estado]}</span>}
        <Link className="admin-console-back-link" to={moduloPath(detalhe.aula.modulo_id)}>Módulo</Link>
      </div>} />
    <nav className="admin-company-editor-tabs" aria-label="Passos do editor">
      {PASSOS.map((p) => <Link key={p.id} to={aulaPath(aulaId, p.id)} aria-current={p.id === passo ? 'page' : undefined}>{p.rotulo}</Link>)}
    </nav>
    {mensagem && <AdminFeedback variant="error">{mensagem}{estado === 'conflito' && <> <button type="button" className="aula-link" onClick={() => void rascunho.recarregar()}>Recarregar</button></>}</AdminFeedback>}
    <div className="collectible-form-scroll">
      {passo === 'dados' && <EditorDados aula={detalhe.aula} onSalvo={rascunho.atualizarAula} onSujo={setDadosSujos} />}
      {passo === 'dados' && documento && <section className="admin-console-settings-card" aria-label="Habilidades da BNCC da aula">
        <SeletorBncc rotulo="Habilidades da BNCC" ajuda="Salvas com o rascunho e publicadas junto com a aula. Entram na seção BNCC do relatório da turma e do relatório da escola." selecionadas={rascunho.bncc} onChange={rascunho.editarBncc} />
      </section>}
      {precisaDocumento && !documento && <SemRascunho aulaId={aulaId} numero={detalhe.publicada?.numero ?? null} onAberto={rascunho.recarregar} />}
      {passo === 'conteudo' && documento && <EditorConteudo aulaId={aulaId} documento={documento} erros={erros} ativa={etapaAtiva} onAtiva={setEtapaAtiva} onChange={rascunho.editar} />}
      {passo === 'quiz' && documento && <EditorQuiz documento={documento} erros={erros} onChange={rascunho.editar} />}
      {passo === 'publicar' && <EditorPublicar rascunho={rascunho} onIrPara={irPara} />}
    </div>
    {prompt}
  </div>;
}
