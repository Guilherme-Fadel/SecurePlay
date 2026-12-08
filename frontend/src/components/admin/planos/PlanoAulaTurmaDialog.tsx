import { useCallback, useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { Modal } from '@/components/ui/modal';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { imprimirTrecho, mensagemDeErro, statusDoErro } from '@/components/admin/turmas/turmaUi';
import { listarHabilidadesDaTurma, type HabilidadeBncc } from '@/services/bncc';
import type { ErroDocumento } from '@/services/adminAulas';
import { obterEdicaoPlanoTurma, obterPlanoTurma, restaurarPlanoTurma, salvarPlanoTurma, type EdicaoPlanoTurma, type PlanoAulaDocumento, type PlanoAulaTurma } from '@/services/planosAula';
import { PlanoAulaCampos } from './PlanoAulaCampos';
import { PlanoAulaLeitura } from './PlanoAulaLeitura';
import './planos.css';

const dataBr = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

function errosDaResposta(error: unknown): Record<string, string> {
  if (!isAxiosError(error)) return {};
  const dados = error.response?.data as { erros?: unknown } | undefined;
  const lista = Array.isArray(dados?.erros) ? dados.erros as ErroDocumento[] : [];
  return Object.fromEntries(lista.filter((e) => typeof e?.caminho === 'string').map((e) => [e.caminho, e.mensagem]));
}

type Estado =
  | { modo: 'carregando' }
  | { modo: 'erro'; texto: string }
  | { modo: 'vazio' }
  | { modo: 'ler'; plano: PlanoAulaTurma }
  | { modo: 'editar'; edicao: EdicaoPlanoTurma };

/** Editor do plano da turma: mesmos campos do console, sem enviar arquivos novos. */
function EditorDaTurma({ turmaId, edicao, onSalvo, onCancelar, onSujo }: {
  turmaId: number; edicao: EdicaoPlanoTurma; onSalvo: () => void; onCancelar: () => void; onSujo: (sujo: boolean) => void;
}) {
  const [doc, setDoc] = useState<PlanoAulaDocumento>(edicao.documento);
  const [bncc, setBncc] = useState<HabilidadeBncc[]>(edicao.bncc);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const buscar = useCallback((busca: string, page: number) => listarHabilidadesDaTurma(turmaId, busca, page), [turmaId]);
  const mudar = (proximo: PlanoAulaDocumento) => { setDoc(proximo); onSujo(true); };
  const salvar = async () => {
    setSalvando(true);
    setAviso(null);
    try {
      await salvarPlanoTurma(turmaId, edicao.modulo.id, edicao.revisao, { ...doc, bncc: bncc.map((h) => h.id) });
      onSujo(false);
      onSalvo();
    } catch (e) {
      setErros(errosDaResposta(e));
      setAviso(mensagemDeErro(e, 'Não foi possível salvar o plano.'));
    } finally { setSalvando(false); }
  };
  const inicio = edicao.origem === 'turma' ? 'Você está editando o plano desta turma.'
    : edicao.origem === 'secureplay' ? 'Este é o plano da SecurePlay. Ao salvar, ele vira o plano desta turma; o original continua disponível.'
      : 'Este módulo ainda não tem plano. Escreva o roteiro da aula para esta turma.';
  return <div className="plano-editor plano-turma-editor">
    <p className="aula-status-linha">{inicio} Só esta turma vê as mudanças.</p>
    {aviso && <AdminFeedback variant="error">{aviso}</AdminFeedback>}
    <PlanoAulaCampos moduloId={edicao.modulo.id} doc={doc} bncc={bncc} erros={erros} onDoc={mudar} onBncc={(lista) => { setBncc(lista); onSujo(true); }}
      materiaisFixos ajudaBncc="Aparecem no plano que você imprime." buscarBncc={buscar} />
    <div className="plano-turma-rodape">
      <AppButton variant="ghost" disabled={salvando} onClick={onCancelar}>Cancelar</AppButton>
      <AppButton disabled={salvando} onClick={() => void salvar()}>{salvando ? 'Salvando…' : 'Salvar plano da turma'}</AppButton>
    </div>
  </div>;
}

/**
 * Plano de aula de um módulo da jornada. Todos leem e imprimem; professor vinculado, coordenação e
 * direção adaptam para a turma (a partir do plano da SecurePlay ou do zero) e podem voltar ao original.
 */
export function PlanoAulaTurmaDialog({ turmaId, modulo, podeEditar, onMudou, onClose }: {
  turmaId: number; modulo: { id: number; titulo: string } | null; podeEditar: boolean; onMudou: () => void; onClose: () => void;
}) {
  const [estado, setEstado] = useState<Estado>({ modo: 'carregando' });
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [sujo, setSujo] = useState(false);

  const ler = useCallback(async (moduloId: number) => {
    setEstado({ modo: 'carregando' });
    try { setEstado({ modo: 'ler', plano: await obterPlanoTurma(turmaId, moduloId) }); } catch (e) {
      if (statusDoErro(e) === 404 && podeEditar) setEstado({ modo: 'vazio' });
      else setEstado({ modo: 'erro', texto: mensagemDeErro(e, 'Não foi possível abrir o plano de aula.') });
    }
  }, [turmaId, podeEditar]);

  useEffect(() => {
    if (!modulo) return;
    setAviso(null);
    setSujo(false);
    void ler(modulo.id);
  }, [modulo, ler]);

  const editar = async () => {
    if (!modulo) return;
    setOcupado(true);
    setAviso(null);
    try { setEstado({ modo: 'editar', edicao: await obterEdicaoPlanoTurma(turmaId, modulo.id) }); } catch (e) { setAviso(mensagemDeErro(e, 'Não foi possível abrir o editor.')); } finally { setOcupado(false); }
  };

  const restaurar = async (plano: PlanoAulaTurma) => {
    const pergunta = plano.tem_plano_secureplay
      ? 'Voltar ao plano da SecurePlay? As mudanças feitas para esta turma serão apagadas.'
      : 'Excluir o plano desta turma? Este módulo ficará sem plano de aula.';
    if (!modulo || !window.confirm(pergunta)) return;
    setOcupado(true);
    try {
      await restaurarPlanoTurma(turmaId, modulo.id);
      onMudou();
      await ler(modulo.id);
      setAviso(plano.tem_plano_secureplay ? 'A turma voltou a usar o plano da SecurePlay.' : 'Plano da turma excluído.');
    } catch (e) { setAviso(mensagemDeErro(e, 'Não foi possível desfazer.')); } finally { setOcupado(false); }
  };

  const fechar = () => {
    if (estado.modo === 'editar' && sujo && !window.confirm('Sair sem salvar? As mudanças no plano serão perdidas.')) return;
    onClose();
  };

  const selo = (plano: PlanoAulaTurma) => (plano.origem === 'turma'
    ? `Plano desta turma${plano.adaptado_em ? ` · atualizado em ${dataBr(plano.adaptado_em)}` : ''}`
    : `Plano da SecurePlay${plano.numero ? ` · versão ${plano.numero}` : ''}`);

  return <Modal open={modulo !== null} onClose={fechar} title={`Plano de aula · ${modulo?.titulo ?? ''}`} maxWidth="760px">
    <div className="plano-turma">
      {aviso && <AdminFeedback>{aviso}</AdminFeedback>}
      {estado.modo === 'carregando' && <LoadingIndicator label="Carregando plano de aula" />}
      {estado.modo === 'erro' && <p role="alert">{estado.texto}</p>}
      {estado.modo === 'vazio' && <div className="plano-turma-vazio">
        <p>Este módulo ainda não tem plano de aula. Você pode escrever um para esta turma.</p>
        <AppButton disabled={ocupado} onClick={() => void editar()}>Criar plano de aula</AppButton>
      </div>}
      {estado.modo === 'ler' && <>
        <div className="plano-turma-acoes">
          {estado.plano.pode_editar && <AppButton variant="secondary" size="sm" disabled={ocupado} onClick={() => void editar()}>{estado.plano.origem === 'turma' ? 'Editar plano da turma' : 'Adaptar para esta turma'}</AppButton>}
          {estado.plano.pode_editar && estado.plano.origem === 'turma' && <AppButton variant="ghost" size="sm" disabled={ocupado} onClick={() => void restaurar(estado.plano)}>{estado.plano.tem_plano_secureplay ? 'Voltar ao plano da SecurePlay' : 'Excluir plano da turma'}</AppButton>}
          <AppButton variant="ghost" size="sm" onClick={() => imprimirTrecho('imprimindo-plano')}>Imprimir ou salvar em PDF</AppButton>
        </div>
        <p className="plano-turma-impressao">{estado.plano.turma.nome} · impresso em {new Date().toLocaleDateString('pt-BR')}</p>
        <PlanoAulaLeitura plano={{ ...estado.plano, titulo: estado.plano.modulo.titulo, duracao: estado.plano.duracao_minutos, selo: selo(estado.plano) }} />
      </>}
      {estado.modo === 'editar' && modulo && <EditorDaTurma turmaId={turmaId} edicao={estado.edicao} onSujo={setSujo}
        onCancelar={() => { if (!sujo || window.confirm('Descartar as mudanças?')) { setSujo(false); void ler(modulo.id); } }}
        onSalvo={() => { onMudou(); void ler(modulo.id).then(() => setAviso('Plano da turma salvo.')); }} />}
    </div>
  </Modal>;
}
