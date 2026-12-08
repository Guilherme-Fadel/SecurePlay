import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { Modal } from '@/components/ui/modal';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { imprimirTrecho, mensagemDeErro } from '@/components/admin/turmas/turmaUi';
import { desvincularPlano, NOME_TIPO, obterPlanoNaTurma, type PlanoNaTurma } from '@/services/planosAula';
import { PlanoAulaLeitura } from './PlanoAulaLeitura';
import { planoPath } from './planosRotas';
import './planos.css';

const dataBr = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

/**
 * Plano vinculado a um módulo ou a uma aula da turma: todos que veem a turma leem e imprimem. Quem escreveu
 * edita pela biblioteca; quem edita o pedagógico da turma pode tirar o plano dela (ele continua na biblioteca).
 */
export function PlanoNaTurmaDialog({ turmaId, aberto, podeDesvincular, onMudou, onClose }: {
  turmaId: number; aberto: { planoId: number; rotulo: string } | null; podeDesvincular: boolean; onMudou: () => void; onClose: () => void;
}) {
  const [plano, setPlano] = useState<PlanoNaTurma | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (!aberto) return;
    let ativo = true;
    setPlano(null);
    setErro(null);
    obterPlanoNaTurma(turmaId, aberto.planoId).then((p) => { if (ativo) setPlano(p); }, (e: unknown) => { if (ativo) setErro(mensagemDeErro(e, 'Não foi possível abrir o plano.')); });
    return () => { ativo = false; };
  }, [turmaId, aberto]);

  const desvincular = async () => {
    if (!plano || !window.confirm(`Tirar "${plano.titulo}" desta turma? O plano continua na biblioteca de quem escreveu.`)) return;
    setOcupado(true);
    try { await desvincularPlano(turmaId, plano.id); onMudou(); onClose(); } catch (e) { setErro(mensagemDeErro(e, 'Não foi possível tirar o plano da turma.')); } finally { setOcupado(false); }
  };

  return <Modal open={aberto !== null} onClose={onClose} title={aberto?.rotulo ?? ''} maxWidth="760px">
    <div className="plano-turma">
      {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
      {!plano && !erro && <LoadingIndicator label="Carregando plano" />}
      {plano && <>
        <div className="plano-turma-acoes">
          {plano.meu && <Link className="app-button app-button--secondary app-button--sm" to={planoPath(plano.id)}><span>Editar na biblioteca</span></Link>}
          {podeDesvincular && <AppButton variant="ghost" size="sm" disabled={ocupado} onClick={() => void desvincular()}>Tirar desta turma</AppButton>}
          <AppButton variant="ghost" size="sm" onClick={() => imprimirTrecho('imprimindo-plano')}>Imprimir ou salvar em PDF</AppButton>
        </div>
        <p className="plano-turma-impressao">{plano.turma.nome} · impresso em {new Date().toLocaleDateString('pt-BR')}</p>
        <PlanoAulaLeitura plano={{ ...plano, numero: null, duracao: plano.duracao_minutos,
          selo: `${NOME_TIPO[plano.tipo]} · ${plano.aula ? `${plano.modulo.titulo} · ${plano.aula.titulo}` : plano.modulo.titulo} · ${plano.meu ? 'escrito por você' : plano.autor ?? 'conta removida'} · ${dataBr(plano.updated_at)}` }} />
      </>}
    </div>
  </Modal>;
}
