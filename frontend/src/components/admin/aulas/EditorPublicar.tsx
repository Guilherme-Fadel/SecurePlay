import { useCallback, useEffect, useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { mensagemDeErro } from '@/components/admin/turmas/turmaUi';
import { EtapaBlocos } from '@/components/sections/HomePage/Conteudos/blocos/EtapaBlocos';
import type { AulaDocumentoPublico, PerguntaQuiz } from '@/lib/aulaDocumento/contrato';
import {
  descartarRascunho, despublicarAula, previaAula, publicarAula, restaurarVersao, versoesAula,
  type ErroDocumento, type VersaoAula,
} from '@/services/adminAulas';
import { descreverCaminho, etapaDoCaminho } from './documentoEditor';
import type { RascunhoAula } from './useRascunhoAula';
import '@/styles/lesson.css';

const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const nada = () => undefined;

function Pendencias({ lista, rascunho, onIrPara }: { lista: ErroDocumento[]; rascunho: RascunhoAula; onIrPara: (etapa: number | null) => void }) {
  if (!lista.length) return <p className="aula-pronta">Nenhuma pendência: a aula pode ser publicada.</p>;
  return <ul className="aula-pendencias">
    {lista.map((p, i) => <li key={`${p.caminho}:${i}`}>
      <button type="button" onClick={() => onIrPara(etapaDoCaminho(p.caminho))}>
        <strong>{descreverCaminho(p.caminho, rascunho.documento)}</strong><span>{p.mensagem}</span>
      </button>
    </li>)}
  </ul>;
}

function Previa({ documento, quiz }: { documento: AulaDocumentoPublico; quiz: PerguntaQuiz[] }) {
  return <div className="lesson-v aula-previa">
    {documento.etapas.map((etapa, i) => <section key={etapa.id} className="lesson-pane" aria-label={`Etapa ${i + 1}`}>
      <p className="aula-previa-rotulo">Etapa {i + 1} · {etapa.rotulo}</p>
      <EtapaBlocos etapa={etapa} headingRef={null} onVideoAssistido={nada} />
    </section>)}
    {quiz.length > 0 && <section className="lesson-pane lesson-page" aria-label="Quiz">
      <p className="aula-previa-rotulo">Quiz</p>
      <ol className="lesson-quiz-review">
        {quiz.map((q) => <li key={q.id}>
          <strong>{q.pergunta}</strong>
          <ul>{q.alternativas.map((alt, j) => <li key={j} className={j === q.correta ? 'is-certa' : undefined}>{alt}{j === q.correta ? ' (certa)' : ''}</li>)}</ul>
          {q.explicacao && <p>{q.explicacao}</p>}
        </li>)}
      </ol>
    </section>}
  </div>;
}

/** Pendências, prévia como o aluno vê, publicação e histórico de versões. */
export function EditorPublicar({ rascunho, onIrPara }: { rascunho: RascunhoAula; onIrPara: (etapa: number | null) => void }) {
  const { detalhe, estado, pendencias, salvarAgora, recarregar } = rascunho;
  const aulaId = detalhe?.aula.id ?? 0;
  const [previa, setPrevia] = useState<{ documento: AulaDocumentoPublico; quiz: PerguntaQuiz[] } | null>(null);
  const [versoes, setVersoes] = useState<VersaoAula[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string } | null>(null);
  const [bloqueios, setBloqueios] = useState<ErroDocumento[]>([]);

  const atualizar = useCallback(async () => {
    try {
      const [p, v] = await Promise.all([previaAula(aulaId).catch(() => null), versoesAula(aulaId)]);
      setPrevia(p);
      setVersoes(v);
    } catch (error) {
      setAviso({ erro: true, texto: mensagemDeErro(error, 'Não foi possível carregar a prévia.') });
    }
  }, [aulaId]);

  useEffect(() => { void salvarAgora().then(atualizar); }, [salvarAgora, atualizar]);

  const agir = async (acao: () => Promise<string>) => {
    setOcupado(true);
    setAviso(null);
    try {
      setAviso({ erro: false, texto: await acao() });
      await recarregar();
      await atualizar();
    } catch (error) {
      const lista = (error as { response?: { data?: { pendencias?: ErroDocumento[] } } }).response?.data?.pendencias;
      setBloqueios(Array.isArray(lista) ? lista : []);
      setAviso({ erro: true, texto: mensagemDeErro(error, 'Não foi possível concluir a ação.') });
    } finally {
      setOcupado(false);
    }
  };

  if (!detalhe) return null;
  const temRascunho = detalhe.rascunho !== null;
  const lista = bloqueios.length ? bloqueios : pendencias;
  const podePublicar = temRascunho && estado === 'salvo' && !pendencias.length && !ocupado;

  return <div className="aula-publicar">
    {aviso && <AdminFeedback variant={aviso.erro ? 'error' : 'success'}>{aviso.texto}</AdminFeedback>}
    <section className="admin-console-settings-card">
      <h2>Publicação</h2>
      <p className="aula-status-linha">
        {detalhe.aula.active ? 'No ar para os alunos' : 'Oculta para os alunos'}
        {detalhe.publicada ? ` · versão ${detalhe.publicada.numero} publicada em ${dataHora(detalhe.publicada.publicado_em)}` : ' · nunca publicada'}
        {temRascunho ? ' · rascunho com alterações' : ''}
      </p>
      {temRascunho && <Pendencias lista={lista} rascunho={rascunho} onIrPara={onIrPara} />}
      <div className="aula-adicionar">
        <AppButton disabled={!podePublicar} onClick={() => void agir(async () => {
          setBloqueios([]);
          const { numero } = await publicarAula(aulaId, rascunho.revisao());
          return `Versão ${numero} publicada.`;
        })}>{ocupado ? 'Aguarde…' : 'Publicar'}</AppButton>
        {detalhe.aula.active && <AppButton variant="ghost" disabled={ocupado} onClick={() => void agir(async () => { await despublicarAula(aulaId); return 'Aula ocultada para os alunos.'; })}>Ocultar dos alunos</AppButton>}
        {temRascunho && detalhe.publicada && <AppButton variant="ghost" disabled={ocupado} onClick={() => void agir(async () => { await descartarRascunho(aulaId); return 'Rascunho descartado; vale a versão publicada.'; })}>Descartar rascunho</AppButton>}
      </div>
      {estado !== 'salvo' && <small>Aguardando o rascunho ser salvo para liberar a publicação.</small>}
    </section>

    {versoes.length > 0 && <section className="admin-console-settings-card">
      <h2>Versões publicadas</h2>
      <ul className="aula-versoes">
        {versoes.map((v) => <li key={v.numero}>
          <span><strong>Versão {v.numero}</strong> · {v.status === 'publicada' ? 'no ar' : 'arquivada'} · {dataHora(v.publicado_em)}</span>
          <AppButton variant="ghost" size="sm" disabled={ocupado} onClick={() => void agir(async () => { await restaurarVersao(aulaId, v.numero); return `Versão ${v.numero} copiada para o rascunho.`; })}>Copiar para o rascunho</AppButton>
        </li>)}
      </ul>
    </section>}

    <section className="admin-console-settings-card">
      <h2>Prévia</h2>
      <small>Como o aluno vê{temRascunho ? ' o rascunho' : ' a versão no ar'}. No quiz, a resposta certa aparece marcada só aqui.</small>
      {previa ? <Previa documento={previa.documento} quiz={previa.quiz} /> : <p className="aula-vazio">Sem conteúdo para mostrar.</p>}
    </section>
  </div>;
}
