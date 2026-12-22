import { Plus } from 'lucide-react';
import { useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { formatarAbertura } from '@/lib/brasiliaTime';
import { listarDesafios, type DesafioResumo } from '@/services/desafios';
import { CancelarDesafioDialog, DetalheDesafioDialog, EditarMetaDialog, NovoDesafioDialog } from './DesafioDialogs';
import { resumoDoProgresso, rotuloDaSemana, rotuloSituacaoDesafio } from './desafioTurma';
import { podePedagogico, type EscopoTurmas } from './turmaUi';
import './turma-painel.css';

type Acao = { tipo: 'detalhe' | 'editar' | 'cancelar'; desafio: DesafioResumo };

const HISTORICO = 25;

function CartaoDesafio({ desafio, ativa, edita, onAcao }: { desafio: DesafioResumo; ativa: boolean; edita: boolean; onAcao: (acao: Acao) => void }) {
  return <article className="turma-desafio-card" aria-label={`Desafio de ${desafio.jogo_nome}`}>
    <div className="turma-desafio-card-topo">
      <div className="turma-tarefa-info">
        <strong>{desafio.jogo_nome}</strong>
        <small>Semana {rotuloDaSemana(desafio.semana_inicio)} · meta de {desafio.meta} partidas</small>
      </div>
      <span className={`turma-status turma-desafio-status is-${desafio.situacao}`}>{rotuloSituacaoDesafio(desafio.situacao)}</span>
    </div>
    {desafio.situacao === 'agendado'
      ? <p className="turma-hint">Começa {formatarAbertura(desafio.comeca_em)}. Os alunos recebem um aviso no sino.</p>
      : <div className="turma-tarefa-progresso">
        <div className="turma-painel-barra" role="img" aria-label={`${desafio.progresso.total} de ${desafio.meta} partidas`}><span style={{ width: `${desafio.progresso.percentual}%` }} /></div>
        <small>{resumoDoProgresso(desafio.progresso)}</small>
      </div>}
    <div className="flex flex-wrap gap-1">
      {desafio.situacao !== 'agendado' && <AppButton variant="ghost" size="sm" onClick={() => onAcao({ tipo: 'detalhe', desafio })}>Ver partidas</AppButton>}
      {desafio.pode_editar && ativa && <AppButton variant="ghost" size="sm" onClick={() => onAcao({ tipo: 'editar', desafio })}>Alterar meta</AppButton>}
      {desafio.pode_cancelar && edita && <AppButton variant="ghost" size="sm" onClick={() => onAcao({ tipo: 'cancelar', desafio })}>Cancelar</AppButton>}
    </div>
  </article>;
}

function ItemHistorico({ desafio, onAcao }: { desafio: DesafioResumo; onAcao: (acao: Acao) => void }) {
  const medalha = desafio.status === 'concluido';
  return <li className="turma-desafio-item">
    <div className="turma-tarefa-info">
      <button type="button" className="turma-link" onClick={() => onAcao({ tipo: 'detalhe', desafio })}>{desafio.jogo_nome}</button>
      <small>Semana {rotuloDaSemana(desafio.semana_inicio)} · {desafio.status === 'cancelado' ? `meta de ${desafio.meta} partidas` : `${desafio.progresso.total} de ${desafio.meta} partidas`}</small>
    </div>
    <span className={`turma-status turma-desafio-status is-${desafio.situacao}`}>{medalha ? 'Medalha da turma' : rotuloSituacaoDesafio(desafio.situacao)}</span>
  </li>;
}

/** Desafio da semana: o atual e os próximos em destaque; abaixo, as medalhas e os anteriores. */
export function TurmaDesafioTab({ escopo, turmaId, ativa: turmaAtiva }: { escopo: EscopoTurmas; turmaId: number; ativa: boolean }) {
  // Suporte só vê: sem criar, alterar meta nem cancelar. O aviso de arquivada usa `turmaAtiva`.
  const edita = podePedagogico(escopo);
  const ativa = turmaAtiva && edita;
  const [criando, setCriando] = useState(false);
  const [acao, setAcao] = useState<Acao | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const filtros = { page: 1, pageSize: HISTORICO };
  const query = useCachedQuery(adminQueryKey('classes', escopo.empresaId, { turmaId, desafios: filtros }), () => listarDesafios(turmaId, filtros));
  const itens = query.data?.items ?? [];
  const vigentes = itens.filter((d) => d.situacao === 'em_andamento' || d.situacao === 'agendado').reverse();
  const anteriores = itens.filter((d) => d.situacao !== 'em_andamento' && d.situacao !== 'agendado');
  const medalhas = anteriores.filter((d) => d.status === 'concluido').length;
  const concluir = (mensagem: string) => { setAcao(null); setCriando(false); setAviso(mensagem); query.refetch(); };
  return (
    <section className="turma-desafio" aria-label="Desafio da semana">
      {aviso && <AdminFeedback>{aviso}</AdminFeedback>}
      <div className="turma-desafio-topo">
        <p className="turma-hint">Um jogo e uma meta de partidas para a turma inteira, de segunda a domingo. Bateu a meta, a turma ganha a medalha da semana.</p>
        {ativa && <AppButton size="control" icon={<Plus size={16} aria-hidden="true" />} onClick={() => { setAviso(null); setCriando(true); }}>Novo desafio</AppButton>}
      </div>
      {query.loading && !query.data ? <LoadingIndicator label="Carregando desafios" />
        : !query.data ? <p role="alert">Não foi possível carregar os desafios. <AppButton variant="ghost" size="sm" onClick={query.refetch}>Tentar novamente</AppButton></p>
        : <>
          {vigentes.length === 0
            ? <p className="turma-vazio">Nenhum desafio para esta semana nem para as próximas.{ativa ? ' Crie um para a turma.' : ''}</p>
            : <div className="turma-desafio-cards">{vigentes.map((desafio) => <CartaoDesafio key={desafio.id} desafio={desafio} ativa={ativa} edita={edita} onAcao={setAcao} />)}</div>}
          {anteriores.length > 0 && <div className="turma-desafio-historico">
            <h2 className="turma-desafio-subtitulo">Anteriores{medalhas ? ` · ${medalhas} ${medalhas === 1 ? 'medalha' : 'medalhas'}` : ''}</h2>
            <ul className="turma-painel-lista">{anteriores.map((desafio) => <ItemHistorico key={desafio.id} desafio={desafio} onAcao={setAcao} />)}</ul>
          </div>}
        </>}
      {!turmaAtiva && <p className="turma-hint">Turma arquivada: reative a turma para criar desafios.</p>}
      {criando && <NovoDesafioDialog escopo={escopo} turmaId={turmaId} onClose={() => setCriando(false)} onCriado={(desafio) => concluir(`Desafio de ${desafio.jogo_nome} criado.`)} />}
      {acao?.tipo === 'detalhe' && <DetalheDesafioDialog escopo={escopo} turmaId={turmaId} desafio={acao.desafio} onClose={() => setAcao(null)} />}
      {acao?.tipo === 'editar' && <EditarMetaDialog escopo={escopo} turmaId={turmaId} desafio={acao.desafio} onClose={() => setAcao(null)} onSalvo={() => concluir('Meta atualizada.')} />}
      {acao?.tipo === 'cancelar' && <CancelarDesafioDialog escopo={escopo} turmaId={turmaId} desafio={acao.desafio} onClose={() => setAcao(null)} onCancelado={() => concluir('Desafio cancelado.')} />}
    </section>
  );
}
