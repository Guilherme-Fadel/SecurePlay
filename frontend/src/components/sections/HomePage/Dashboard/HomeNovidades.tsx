import { useCallback, useEffect, useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { Modal } from '@/components/ui/modal';
import { getChallengeArtwork } from '@/lib/challengeArtwork';
import { TarefaItem, abrirTarefa, type AbrirTarefa } from './HomeTarefas';
import { textoDaMeta, textoDoPrazo } from './homeDesafioModel';
import { avisosEmOrdem, chaveDosVistos, lerVistos, marcarVistos, novidadesDe, temNovidade, type AvisoNovo, type Novidades, type Vistos } from './homeAvisosModel';
import { useCarrossel } from './useCarrossel';
import { useAvisosDoAluno, useEntrarNaSala } from './useAvisosDoAluno';

const TAREFAS_VISIVEIS = 3;

function ler(usuarioId: number): Vistos {
  try {
    return lerVistos(localStorage.getItem(chaveDosVistos(usuarioId)));
  } catch {
    return lerVistos(null);
  }
}

function guardar(usuarioId: number, vistos: Vistos) {
  try {
    localStorage.setItem(chaveDosVistos(usuarioId), JSON.stringify(vistos));
  } catch {
    // Sem localStorage (modo privado): o aviso pode voltar na próxima visita.
  }
}

function Aviso({ aviso, abrir, onEntrar }: { aviso: AvisoNovo; abrir: AbrirTarefa; onEntrar: (codigo: string) => void }) {
  if (aviso.tipo === 'sala') {
    return (
      <div className="hv-news-slide">
        <div className="hv-daily-row">
          <span className="hv-daily-art" aria-hidden="true"><img src={getChallengeArtwork(null, 'quiz-relampago')} alt="" width={56} height={56} /></span>
          <div><p className="hv-eyebrow">Ao vivo agora</p><strong><i className="hv-live-dot is-aberta" aria-hidden="true" />Tem uma sala aberta!</strong><small>{aviso.sala.fonte_titulo}</small></div>
        </div>
        <p className="hv-muted">O professor abriu uma sala para a turma. Quer entrar e jogar junto?</p>
        <AppButton variant="chunky" tone="yellow" size="md" className="hv-daily-cta" onClick={() => onEntrar(aviso.sala.codigo)}>Entrar na sala</AppButton>
      </div>
    );
  }
  if (aviso.tipo === 'tarefas') {
    const { tarefas } = aviso;
    const extras = tarefas.length - TAREFAS_VISIVEIS;
    return (
      <div className="hv-news-slide">
        <div><p className="hv-eyebrow">Combinado com a turma</p><strong className="hv-news-title">{tarefas.length === 1 ? 'Nova tarefa da turma' : `${tarefas.length} novas tarefas da turma`}</strong></div>
        <ul className="hv-tasks-list hv-modal-list">
          {tarefas.slice(0, TAREFAS_VISIVEIS).map((tarefa) => <TarefaItem key={tarefa.id} tarefa={tarefa} onAbrir={() => abrirTarefa(tarefa, abrir)} />)}
        </ul>
        {extras > 0 && <p className="hv-muted">E mais {extras === 1 ? '1 tarefa' : `${extras} tarefas`} no card Tarefas da Home.</p>}
      </div>
    );
  }
  const { desafio } = aviso;
  return (
    <div className="hv-news-slide">
      <div className="hv-daily-row">
        <span className="hv-daily-art" aria-hidden="true"><img src={getChallengeArtwork(null, desafio.game_key)} alt="" width={56} height={56} /></span>
        <div><p className="hv-eyebrow">Toda a turma junta</p><strong>Novo desafio da semana</strong><small>{desafio.jogo_nome} · {textoDoPrazo(desafio.termina_em)}</small></div>
      </div>
      <p className="hv-muted">{textoDaMeta(desafio.total, desafio.meta, false)}</p>
      <AppButton variant="chunky" tone="yellow" size="md" className="hv-daily-cta" aria-label={`Jogar ${desafio.jogo_nome}`} onClick={abrir.onOpenJogos}>Jogar agora</AppButton>
    </div>
  );
}

const ROTULO: Record<AvisoNovo['tipo'], string> = { sala: 'Sala ao vivo', tarefas: 'Tarefas', desafio: 'Desafio da semana' };

interface HomeNovidadesProps extends AbrirTarefa {
  onAbertoChange?: (aberto: boolean) => void;
}

/**
 * Aviso de novidades do aluno ao abrir a Home: sala aberta, tarefas novas e desafio novo,
 * em carrossel. Aparece só com o que ainda não foi visto neste aparelho; ao fechar, marca como visto.
 */
export function HomeNovidades({ onOpenAula, onOpenJogos, onAbertoChange }: HomeNovidadesProps) {
  const dados = useAvisosDoAluno();
  const entrarNaSala = useEntrarNaSala();
  const [novidades, setNovidades] = useState<Novidades | null>(null);
  const avisos = novidades ? avisosEmOrdem(novidades) : [];
  const carrossel = useCarrossel({ total: Math.max(1, avisos.length) });
  const { ir } = carrossel;
  const { usuarioId, pronto } = dados;
  const assinatura = [dados.sala?.id ?? '', dados.sala?.estou_na_sala ? 1 : 0, dados.tarefas.map((t) => t.id).join(','), dados.desafio?.id ?? ''].join('|');

  useEffect(() => {
    if (!pronto || !usuarioId || novidades) return;
    const novas = novidadesDe(dados, ler(usuarioId));
    if (temNovidade(novas)) setNovidades(novas);
    // A assinatura resume os dados: reavalia quando chega algo novo (ex.: sala aberta agora).
  }, [pronto, usuarioId, assinatura, novidades]);

  useEffect(() => {
    onAbertoChange?.(novidades !== null);
  }, [novidades, onAbertoChange]);

  const fechar = useCallback(() => {
    if (novidades && usuarioId) guardar(usuarioId, marcarVistos(ler(usuarioId), novidades));
    setNovidades(null);
    ir(0);
  }, [novidades, usuarioId, ir]);

  const abrir: AbrirTarefa = {
    onOpenAula: (moduloId, aulaId) => { fechar(); onOpenAula(moduloId, aulaId); },
    onOpenJogos: () => { fechar(); onOpenJogos(); },
  };
  const entrar = (codigo: string) => { fechar(); entrarNaSala(codigo); };

  const total = avisos.length;
  const ultimo = carrossel.indice >= total - 1;
  return (
    <Modal open={total > 0} onClose={fechar} title="Novidades para você" eyebrow={total > 1 ? `${carrossel.indice + 1} de ${total}` : 'Aviso da turma'} variant="card" maxWidth="max-w-xl">
      <div className="hv-news" aria-roledescription="carrossel" aria-label="Novidades">
        <div className="hv-carousel-track" {...carrossel.trilho}>
          {avisos.map((aviso, indice) => {
            const ativo = indice === carrossel.indice;
            return (
              <div key={aviso.tipo} className={`hv-slide${ativo ? ' is-active' : ''}`} role="group" aria-roledescription="slide" aria-label={`${indice + 1} de ${total}: ${ROTULO[aviso.tipo]}`} aria-hidden={!ativo} {...(ativo ? {} : { inert: '' })}>
                <Aviso aviso={aviso} abrir={abrir} onEntrar={entrar} />
              </div>
            );
          })}
        </div>
        <div className="hv-news-foot">
          {total > 1 ? (
            <div className="hv-carousel-dots" role="group" aria-label="Escolher o aviso">
              {avisos.map((aviso, indice) => (
                <button key={aviso.tipo} type="button" className="hv-carousel-dot" aria-label={ROTULO[aviso.tipo]} aria-current={indice === carrossel.indice ? 'true' : undefined} onClick={() => carrossel.ir(indice)} />
              ))}
            </div>
          ) : <span />}
          <div className="hv-news-actions">
            {total > 1 && carrossel.indice > 0 && <AppButton variant="chunky" tone="ghost" size="sm" onClick={() => carrossel.passo(-1)}>Voltar</AppButton>}
            {ultimo
              ? <AppButton variant="chunky" tone="ghost" size="sm" onClick={fechar}>Entendi</AppButton>
              : <AppButton variant="chunky" tone="blue" size="sm" onClick={() => carrossel.passo(1)}>Próximo</AppButton>}
          </div>
        </div>
      </div>
    </Modal>
  );
}
