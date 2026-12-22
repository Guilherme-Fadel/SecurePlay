import { useState, type CSSProperties, type ReactNode } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { Modal } from '@/components/ui/modal';
import { getChallengeArtwork } from '@/lib/challengeArtwork';
import { missionRoomAssets } from '@/lib/staticArtwork';
import type { DesafioDoAluno } from '@/services/desafios';
import type { TarefaDoAluno } from '@/services/tarefas';
import { DailyChallenge } from './DailyChallenge';
import { DesafioItem, TrilhaDoDesafio } from './HomeDesafio';
import { TarefaItem, abrirTarefa, rotuloDoBotao, type AbrirTarefa } from './HomeTarefas';
import { estadoAoVivo, type EstadoAoVivo, type SalaDoAluno } from './homeAvisosModel';
import { prazoDoAluno, rotuloDoTipo } from './homeTarefasModel';
import { textoDasMedalhas, textoDoPrazo } from './homeDesafioModel';
import { useCarrossel } from './useCarrossel';
import { useAvisosDoAluno, useEntrarNaSala } from './useAvisosDoAluno';

const INTERVALO_MS = 7000;
// Artes provisórias (as temáticas de Ao vivo, Tarefas e Desafio serão trocadas depois).
const ARTE_AO_VIVO = getChallengeArtwork(null, 'quiz-relampago');
const ARTE_TAREFAS = missionRoomAssets['icon-flag'];
const ARTE_DESAFIO = getChallengeArtwork(null, 'caca-phishing');

function Cabeca({ eyebrow, titulo, id }: { eyebrow: string; titulo: string; id: string }) {
  return <div><p className="hv-eyebrow">{eyebrow}</p><h2 id={id} className="hv-display">{titulo}</h2></div>;
}

function Linha({ arte, titulo, detalhe, antes }: { arte?: string; titulo: ReactNode; detalhe?: ReactNode; antes?: ReactNode }) {
  return (
    <div className="hv-daily-row">
      <span className="hv-daily-art" aria-hidden="true">{arte && <img src={arte} alt="" width={56} height={56} />}</span>
      <div>
        <strong>{antes}{titulo}</strong>
        {detalhe && <small>{detalhe}</small>}
      </div>
    </div>
  );
}

const TEXTO_AO_VIVO: Record<EstadoAoVivo, { titulo: string; detalhe: string }> = {
  'sem-sala': { titulo: 'Nenhuma sala aberta', detalhe: 'Quando o professor abrir uma sala, ela aparece aqui.' },
  aberta: { titulo: 'Sala aberta agora', detalhe: 'Entre e jogue junto com a turma!' },
  dentro: { titulo: 'Você está na sala', detalhe: 'Volte para a sala para continuar jogando.' },
};

function SlideAoVivo({ sala }: { sala: SalaDoAluno | null }) {
  const entrar = useEntrarNaSala();
  const estado = estadoAoVivo(sala);
  const texto = TEXTO_AO_VIVO[estado];
  return (
    <>
      <Cabeca eyebrow="Quiz com a turma" titulo="Ao vivo" id="hv-slide-live" />
      <Linha
        arte={ARTE_AO_VIVO}
        antes={<i className={`hv-live-dot is-${estado}`} aria-hidden="true" />}
        titulo={texto.titulo}
        detalhe={sala ? sala.fonte_titulo : texto.detalhe}
      />
      {sala && <p className="hv-muted">{texto.detalhe}</p>}
      <AppButton variant="chunky" tone={estado === 'aberta' ? 'yellow' : 'ghost'} size="md" className="hv-daily-cta" disabled={!sala} onClick={() => sala && entrar(sala.codigo)}>
        {estado === 'dentro' ? 'Voltar para a sala' : 'Entrar na sala'}
      </AppButton>
    </>
  );
}

function SlideTarefas({ tarefas, abrir, onVerTodas }: { tarefas: TarefaDoAluno[]; abrir: AbrirTarefa; onVerTodas: () => void }) {
  const [primeira] = tarefas;
  let corpo: ReactNode;
  if (!primeira) {
    corpo = <Linha arte={ARTE_TAREFAS} titulo="Nenhuma tarefa agora" detalhe="Quando o professor passar uma tarefa, ela aparece aqui." />;
  } else if (tarefas.length === 1) {
    const prazo = prazoDoAluno(primeira.prazo);
    corpo = (
      <>
        <Linha arte={ARTE_TAREFAS} titulo={primeira.titulo} detalhe={`${rotuloDoTipo(primeira.tipo)} · ${prazo.texto}`} />
        {primeira.instrucao && <p className="hv-muted hv-slide-note">{primeira.instrucao}</p>}
        <AppButton variant="chunky" tone="yellow" size="md" className="hv-daily-cta" aria-label={`${rotuloDoBotao(primeira)}: ${primeira.titulo}`} onClick={() => abrirTarefa(primeira, abrir)}>
          {rotuloDoBotao(primeira)}
        </AppButton>
      </>
    );
  } else {
    corpo = (
      <>
        <Linha arte={ARTE_TAREFAS} titulo={`${tarefas.length} tarefas para fazer`} detalhe={`A primeira: ${primeira.titulo}`} />
        <AppButton variant="chunky" tone="yellow" size="md" className="hv-daily-cta" onClick={onVerTodas}>Ver as tarefas</AppButton>
      </>
    );
  }
  return (
    <>
      <Cabeca eyebrow="Combinado com a turma" titulo="Tarefas" id="hv-slide-tasks" />
      {corpo}
    </>
  );
}

function SlideDesafio({ desafios, medalhas, onJogar, onVerTodos }: { desafios: DesafioDoAluno[]; medalhas: number; onJogar: () => void; onVerTodos: () => void }) {
  const [desafio] = desafios;
  let corpo: ReactNode;
  if (!desafio) {
    corpo = <Linha arte={ARTE_DESAFIO} titulo="Sem desafio esta semana" detalhe={textoDasMedalhas(medalhas) ?? 'Quando o professor lançar um desafio, ele aparece aqui.'} />;
  } else if (desafios.length === 1) {
    const concluido = desafio.status === 'concluido';
    corpo = (
      <>
        <Linha arte={getChallengeArtwork(null, desafio.game_key)} titulo={desafio.jogo_nome} detalhe={`${desafio.total} / ${desafio.meta} partidas da turma · ${textoDoPrazo(desafio.termina_em)}`} />
        <TrilhaDoDesafio desafio={desafio} />
        {textoDasMedalhas(medalhas) && <p className="hv-muted">{textoDasMedalhas(medalhas)}</p>}
        <AppButton variant="chunky" tone={concluido ? 'ghost' : 'yellow'} size="md" className="hv-daily-cta" aria-label={`Jogar ${desafio.jogo_nome}`} onClick={onJogar}>
          {concluido ? 'Jogar mais' : 'Jogar agora'}
        </AppButton>
      </>
    );
  } else {
    corpo = (
      <>
        <Linha arte={getChallengeArtwork(null, desafio.game_key)} titulo={`${desafios.length} desafios da turma`} detalhe={`O primeiro: ${desafio.jogo_nome}`} />
        <AppButton variant="chunky" tone="yellow" size="md" className="hv-daily-cta" onClick={onVerTodos}>Ver os desafios</AppButton>
      </>
    );
  }
  return (
    <>
      <Cabeca eyebrow="Toda a turma junta" titulo="Desafio da semana" id="hv-slide-challenge" />
      {corpo}
    </>
  );
}

interface HomeMissaoCarrosselProps extends AbrirTarefa {
  /** Pausa o avanço automático (ex.: o aviso de novidades está aberto). */
  pausado?: boolean;
}

/**
 * Card "Missão do dia" do aluno: carrossel com Missão do dia, Ao vivo, Tarefas e Desafio.
 * Avança sozinho; as bolinhas e o arraste trocam o slide. Gestão vê só a missão.
 */
export function HomeMissaoCarrossel({ onOpenAula, onOpenJogos, pausado = false }: HomeMissaoCarrosselProps) {
  const avisos = useAvisosDoAluno();
  const [lista, setLista] = useState<'tarefas' | 'desafios' | null>(null);
  const desafios = avisos.desafio ? [avisos.desafio] : [];
  const abrir: AbrirTarefa = {
    onOpenAula: (moduloId, aulaId) => { setLista(null); onOpenAula(moduloId, aulaId); },
    onOpenJogos: () => { setLista(null); onOpenJogos(); },
  };
  const slides = [
    { rotulo: 'Missão do dia', conteudo: <DailyChallenge slide /> },
    { rotulo: 'Ao vivo', conteudo: <SlideAoVivo sala={avisos.sala} /> },
    { rotulo: 'Tarefas', conteudo: <SlideTarefas tarefas={avisos.tarefas} abrir={abrir} onVerTodas={() => setLista('tarefas')} /> },
    { rotulo: 'Desafio da semana', conteudo: <SlideDesafio desafios={desafios} medalhas={avisos.medalhas} onJogar={abrir.onOpenJogos} onVerTodos={() => setLista('desafios')} /> },
  ];
  const carrossel = useCarrossel({ total: slides.length, intervaloMs: INTERVALO_MS, pausado: pausado || lista !== null });

  if (!avisos.aluno) return <DailyChallenge />;

  return (
    <>
      <section className="hv-card hv-daily hv-carousel" aria-roledescription="carrossel" aria-label="Missão do dia e avisos da turma" {...carrossel.raiz}>
        <div className="hv-carousel-viewport">
        <div className="hv-carousel-track" style={{ '--hv-i': carrossel.indice } as CSSProperties} {...carrossel.trilho}>
          {slides.map((slide, indice) => {
            const ativo = indice === carrossel.indice;
            return (
              <div
                key={slide.rotulo}
                className={`hv-slide${ativo ? ' is-active' : ''}`}
                role="group"
                aria-roledescription="slide"
                aria-label={`${indice + 1} de ${slides.length}: ${slide.rotulo}`}
                aria-hidden={!ativo}
                {...(ativo ? {} : { inert: '' })}
              >
                {slide.conteudo}
              </div>
            );
          })}
        </div>
        </div>
        <div className="hv-carousel-dots" role="group" aria-label="Escolher o slide">
          {slides.map((slide, indice) => (
            <button
              key={slide.rotulo}
              type="button"
              className="hv-carousel-dot"
              aria-label={slide.rotulo}
              aria-current={indice === carrossel.indice ? 'true' : undefined}
              onClick={() => carrossel.ir(indice)}
            />
          ))}
        </div>
      </section>
      <Modal open={lista === 'tarefas'} onClose={() => setLista(null)} title="Tarefas da turma" eyebrow="Combinado com a turma" variant="card" maxWidth="max-w-2xl">
        <ul className="hv-tasks-list hv-modal-list">
          {avisos.tarefas.map((tarefa) => <TarefaItem key={tarefa.id} tarefa={tarefa} onAbrir={() => abrirTarefa(tarefa, abrir)} />)}
        </ul>
      </Modal>
      <Modal open={lista === 'desafios'} onClose={() => setLista(null)} title="Desafios da semana" eyebrow="Toda a turma junta" variant="card" maxWidth="max-w-2xl">
        <ul className="hv-tasks-list hv-modal-list">
          {desafios.map((desafio) => <DesafioItem key={desafio.id} desafio={desafio} onJogar={abrir.onOpenJogos} />)}
        </ul>
      </Modal>
    </>
  );
}
