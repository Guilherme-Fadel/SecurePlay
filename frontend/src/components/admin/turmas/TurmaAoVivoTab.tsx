import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { formatarAbertura } from '@/lib/brasiliaTime';
import { listarSalasAoVivo, salaAbertaDaTurma, type SalaAberta, type SalaEncerradaResumo } from '@/services/aoVivo';
import { codigoEspacado, rotaDaApresentacao, rotuloDaFase } from '@/components/aoVivo/aoVivoModel';
import { DetalheSalaAoVivoDialog, EncerrarSalaAoVivoDialog, NovaSalaAoVivoDialog } from './AoVivoDialogs';
import { podePedagogico, rotaTurma, type EscopoTurmas } from './turmaUi';
import './turma-painel.css';

const HISTORICO = 25;

function CartaoSalaAberta({ sala, edita, onRetomar, onEncerrar }: { sala: SalaAberta; edita: boolean; onRetomar: () => void; onEncerrar: () => void }) {
  return <article className="turma-desafio-card" aria-label={`Sala ao vivo ${codigoEspacado(sala.codigo)}`}>
    <div className="turma-desafio-card-topo">
      <div className="turma-tarefa-info">
        <strong>{sala.fonte_titulo}</strong>
        <small>Código {codigoEspacado(sala.codigo)} · {sala.participantes} {sala.participantes === 1 ? 'aluno na sala' : 'alunos na sala'}</small>
      </div>
      <span className="turma-status turma-desafio-status">{rotuloDaFase(sala.fase)}</span>
    </div>
    {edita && <>
    <p className="turma-hint">Se a tela de apresentação fechou, a sala fica pausada até você voltar.</p>
    <div className="flex flex-wrap gap-1">
      <AppButton size="sm" onClick={onRetomar}>Retomar apresentação</AppButton>
      <AppButton variant="ghost" size="sm" onClick={onEncerrar}>Encerrar</AppButton>
    </div>
    </>}
  </article>;
}

function ItemSala({ sala, onAbrir }: { sala: SalaEncerradaResumo; onAbrir: () => void }) {
  return <li className="turma-desafio-item">
    <div className="turma-tarefa-info">
      <button type="button" className="turma-link" onClick={onAbrir}>{sala.fonte_titulo}</button>
      <small>{formatarAbertura(sala.encerrada_em)} · {sala.total_perguntas} {sala.total_perguntas === 1 ? 'pergunta' : 'perguntas'} · {sala.participantes} {sala.participantes === 1 ? 'aluno' : 'alunos'}</small>
    </div>
    <span className="turma-status turma-desafio-status">{sala.acerto_medio}% de acerto</span>
  </li>;
}

/** Modo ao vivo: abrir a sala (código no projetor), retomar a apresentação e ver o resultado das salas encerradas. */
export function TurmaAoVivoTab({ escopo, turmaId, ativa: turmaAtiva }: { escopo: EscopoTurmas; turmaId: number; ativa: boolean }) {
  // Suporte só vê: sem abrir, retomar nem encerrar sala. O aviso de arquivada usa `turmaAtiva`.
  const edita = podePedagogico(escopo);
  const ativa = turmaAtiva && edita;
  const navigate = useNavigate();
  const [criando, setCriando] = useState(false);
  const [encerrando, setEncerrando] = useState<SalaAberta | null>(null);
  const [detalhe, setDetalhe] = useState<SalaEncerradaResumo | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const filtros = { page: 1, pageSize: HISTORICO };
  const aberta = useCachedQuery(adminQueryKey('classes', escopo.empresaId, { turmaId, aoVivoAberta: true }), async () => ({ sala: await salaAbertaDaTurma(turmaId) }), { staleTime: 0 });
  const salas = useCachedQuery(adminQueryKey('classes', escopo.empresaId, { turmaId, aoVivoSalas: filtros }), () => listarSalasAoVivo(turmaId, filtros));
  const apresentar = (salaId: string) => navigate(rotaDaApresentacao(salaId, rotaTurma(escopo, turmaId, 'ao-vivo')));
  const sala = aberta.data?.sala ?? null;
  const itens = salas.data?.items ?? [];
  return (
    <section className="turma-desafio" aria-label="Ao vivo">
      {aviso && <AdminFeedback>{aviso}</AdminFeedback>}
      <div className="turma-desafio-topo">
        <p className="turma-hint">Quiz ao vivo em sala: projete a tela, os alunos entram com o código e respondem juntos. Só aparece o apelido de cada um. Não dá XP nem moedas.</p>
        {ativa && aberta.data && !sala && <AppButton size="control" icon={<Plus size={16} aria-hidden="true" />} onClick={() => { setAviso(null); setCriando(true); }}>Nova sala ao vivo</AppButton>}
      </div>
      {aberta.loading && !aberta.data ? <LoadingIndicator label="Procurando sala aberta" />
        : sala && <div className="turma-desafio-cards"><CartaoSalaAberta sala={sala} edita={edita} onRetomar={() => apresentar(sala.id)} onEncerrar={() => setEncerrando(sala)} /></div>}
      {salas.loading && !salas.data ? <LoadingIndicator label="Carregando salas encerradas" />
        : !salas.data ? <p role="alert">Não foi possível carregar as salas encerradas. <AppButton variant="ghost" size="sm" onClick={salas.refetch}>Tentar novamente</AppButton></p>
        : itens.length === 0 ? <p className="turma-vazio">Nenhuma sala encerrada ainda.{ativa ? ' Abra a primeira com um quiz da jornada.' : ''}</p>
        : <div className="turma-desafio-historico">
          <h2 className="turma-desafio-subtitulo">Salas encerradas</h2>
          <ul className="turma-painel-lista">{itens.map((item) => <ItemSala key={item.id} sala={item} onAbrir={() => setDetalhe(item)} />)}</ul>
        </div>}
      {!turmaAtiva && <p className="turma-hint">Turma arquivada: reative a turma para abrir salas ao vivo.</p>}
      {criando && <NovaSalaAoVivoDialog escopo={escopo} turmaId={turmaId} onClose={() => setCriando(false)} onCriada={(nova) => apresentar(nova.id)} />}
      {encerrando && <EncerrarSalaAoVivoDialog escopo={escopo} turmaId={turmaId} sala={encerrando} onClose={() => setEncerrando(null)} onEncerrada={() => { setEncerrando(null); setAviso('Sala encerrada. O resultado está na lista abaixo.'); aberta.refetch(); salas.refetch(); }} />}
      {detalhe && <DetalheSalaAoVivoDialog escopo={escopo} turmaId={turmaId} sala={detalhe} onClose={() => setDetalhe(null)} />}
    </section>
  );
}
