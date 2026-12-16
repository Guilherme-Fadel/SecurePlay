import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { Modal } from '@/components/ui/modal';
import arteAoVivo from '@/assets/static/home-avisos/ao-vivo.webp';
import arteDesafio from '@/assets/static/home-avisos/desafio-semana.webp';
import { TarefaItem, abrirTarefa, type AbrirTarefa } from './HomeTarefas';
import { textoDaMeta, textoDoPrazo } from './homeDesafioModel';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { avisosDaHomeNaoLidos, lerAvisosDaHome } from '@/services/notification';
import { avisosEmOrdem, avisosParaLer, novidadesDe, semOsLidos, temNovidade, type AvisoNovo, type AvisosNaoLidos, type Novidades } from './homeAvisosModel';
import { useCarrossel } from './useCarrossel';
import { useAvisosDoAluno, useEntrarNaSala } from './useAvisosDoAluno';

const TAREFAS_VISIVEIS = 3;
const NADA_LIDO: AvisosNaoLidos = { salas: [], tarefas: [], desafios: [] };

function Aviso({ aviso, abrir, onEntrar }: { aviso: AvisoNovo; abrir: AbrirTarefa; onEntrar: (codigo: string) => void }) {
  if (aviso.tipo === 'sala') {
    return (
      <div className="hv-news-slide">
        <div className="hv-daily-row">
          <span className="hv-daily-art" aria-hidden="true"><img className="hv-pixel-art" src={arteAoVivo} alt="" width={48} height={48} /></span>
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
        <span className="hv-daily-art" aria-hidden="true"><img className="hv-pixel-art" src={arteDesafio} alt="" width={48} height={48} /></span>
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
 * em carrossel. Aparece só com aviso de notificação ainda não lida; ao fechar, as notificações
 * desses avisos ficam lidas (no sino também), em qualquer aparelho da conta.
 */
export function HomeNovidades({ onOpenAula, onOpenJogos, onAbertoChange }: HomeNovidadesProps) {
  const dados = useAvisosDoAluno();
  const entrarNaSala = useEntrarNaSala();
  const [novidades, setNovidades] = useState<Novidades | null>(null);
  const avisos = novidades ? avisosEmOrdem(novidades) : [];
  const carrossel = useCarrossel({ total: Math.max(1, avisos.length) });
  const { ir } = carrossel;
  // Avisos com notificação não lida: vêm do servidor, então valem para a conta em qualquer aparelho.
  const naoLidos = useCachedQuery('avisos-da-home', avisosDaHomeNaoLidos, { staleTime: 15_000, refetchInterval: 30_000, enabled: dados.aluno });
  // Baixa já dada nesta tela: some na hora, sem esperar a próxima leitura do servidor.
  const [lidos, setLidos] = useState<AvisosNaoLidos>(NADA_LIDO);
  const pronto = dados.pronto && !!naoLidos.data;
  const pendentes = naoLidos.data ? semOsLidos(naoLidos.data, lidos) : NADA_LIDO;
  const assinatura = [dados.sala?.id ?? '', dados.sala?.estou_na_sala ? 1 : 0, dados.tarefas.map((t) => t.id).join(','), dados.desafio?.id ?? '', pendentes.salas.join(','), pendentes.tarefas.join(','), pendentes.desafios.join(',')].join('|');

  useEffect(() => {
    if (!pronto || novidades) return;
    const novas = novidadesDe(dados, pendentes);
    if (temNovidade(novas)) setNovidades(novas);
    // A assinatura resume os dados: reavalia quando chega algo novo (ex.: sala aberta agora).
  }, [pronto, assinatura, novidades]);

  useEffect(() => {
    onAbertoChange?.(novidades !== null);
  }, [novidades, onAbertoChange]);

  const fechar = useCallback(() => {
    if (novidades) {
      const vistos = avisosParaLer(novidades);
      setLidos((atual) => ({ salas: [...atual.salas, ...vistos.salas], tarefas: [...atual.tarefas, ...vistos.tarefas], desafios: [...atual.desafios, ...vistos.desafios] }));
      // Falhou a baixa: a janela pode voltar na próxima visita; nada se perde.
      lerAvisosDaHome(vistos).catch(() => undefined);
    }
    setNovidades(null);
    ir(0);
  }, [novidades, ir]);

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
        <div className="hv-carousel-viewport">
        <div className="hv-carousel-track" style={{ '--hv-i': carrossel.indice } as CSSProperties} {...carrossel.trilho}>
          {avisos.map((aviso, indice) => {
            const ativo = indice === carrossel.indice;
            return (
              <div key={aviso.tipo} className={`hv-slide${ativo ? ' is-active' : ''}`} role="group" aria-roledescription="slide" aria-label={`${indice + 1} de ${total}: ${ROTULO[aviso.tipo]}`} aria-hidden={!ativo} {...(ativo ? {} : { inert: '' })}>
                <Aviso aviso={aviso} abrir={abrir} onEntrar={entrar} />
              </div>
            );
          })}
        </div>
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
