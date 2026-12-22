import { useId, useState, type FormEvent } from 'react';
import { getChallengeArtwork } from '@/lib/challengeArtwork';
import type { VisaoAluno } from '@/services/aoVivo';
import { GameWorld, WorldButton, WorldChip, WorldFlags, WorldGuide, WorldPaper, WorldResult, WorldState } from '@/components/sections/HomePage/Challenges/world';
import { LETRAS, codigoCompleto, feedbackDoAluno, limparCodigo, mensagemFinal, rotuloDaPosicao, textoDePontos } from './aoVivoModel';
import { useContagem } from './useContagem';
import { useSalaAluno } from './useSalaAluno';
import { PalcoDecoracao } from './PalcoDecoracao';
import '@/styles/games/quiz.css';
import '@/styles/games/ao-vivo.css';

const ARTWORK = getChallengeArtwork(null, 'quiz-relampago');

function Entrada({ inicial, erro, onEntrar, onExit }: { inicial: string; erro: string | null; onEntrar: (codigo: string) => void; onExit: () => void }) {
  const id = useId();
  const [valor, setValor] = useState(inicial);
  const enviar = (event: FormEvent) => {
    event.preventDefault();
    if (codigoCompleto(valor)) onEntrar(valor);
  };
  return (
    <section className="av-entrada" aria-labelledby={`${id}-titulo`}>
      <WorldPaper>
        <p className="gw-k">Sala ao vivo</p>
        <h1 id={`${id}-titulo`} className="gw-disp h">Qual é o código?</h1>
        <form className="av-form" onSubmit={enviar} noValidate>
          <label htmlFor={`${id}-codigo`} className="sr">Código da sala, 6 números</label>
          <input id={`${id}-codigo`} className="av-campo" inputMode="numeric" autoComplete="off" enterKeyHint="go" placeholder="000000" maxLength={7} value={valor} aria-invalid={!!erro} aria-describedby={erro ? `${id}-erro` : undefined} onChange={(event) => setValor(limparCodigo(event.target.value))} autoFocus />
          {erro && <p id={`${id}-erro`} className="av-erro" role="alert">{erro}</p>}
          <WorldGuide text="O código aparece no telão da sala. São 6 números!" />
          <div className="gw-cta">
            <WorldButton variant="play" type="submit" disabled={!codigoCompleto(valor)}>Entrar na sala</WorldButton>
            <WorldButton variant="ghost" onClick={onExit}>Voltar aos jogos</WorldButton>
          </div>
        </form>
      </WorldPaper>
    </section>
  );
}

function Espera({ visao }: { visao: VisaoAluno }) {
  return (
    <section className="av-espera" aria-live="polite">
      <WorldPaper>
        <p className="gw-k">{visao.fonte_titulo}</p>
        <h1 className="gw-disp">Você entrou!</h1>
        <p>Seu nome na sala:</p>
        <span className="av-apelido">{visao.apelido}</span>
        <WorldGuide text={visao.pausada ? 'O professor deu uma pausa. Já, já a gente continua!' : 'Agora é só esperar o professor começar. Fique de olho no telão!'} />
      </WorldPaper>
    </section>
  );
}

function Pergunta({ visao, segundos, erro, enviando, onResponder }: { visao: VisaoAluno; segundos: number; erro: string | null; enviando: boolean; onResponder: (alternativa: number) => void }) {
  const pergunta = visao.pergunta;
  if (!pergunta) return null;
  const aberta = visao.fase === 'pergunta';
  const resultado = aberta ? null : visao.resultado;
  const escolhida = aberta ? visao.minha_resposta : resultado?.alternativa ?? null;
  const travada = !aberta || visao.pausada || escolhida !== null || enviando;
  const feedback = feedbackDoAluno(resultado);
  const fala = erro ?? (visao.pausada ? 'O professor deu uma pausa. Espere um pouquinho!'
    : aberta ? (escolhida === null ? 'Valendo! Toque na sua resposta.' : 'Resposta enviada! Agora é só esperar.')
    : visao.fase === 'placar' ? 'Olhe o placar no telão!' : 'Olhe no telão quem acertou!');
  return (
    <>
      {feedback && resultado && (
        <WorldPaper className={`av-feedback is-${feedback.tom}`}>
          <h2 className="gw-disp" aria-live="polite">{feedback.titulo}</h2>
          <p>{feedback.texto}</p>
          <div className="av-meus">
            <WorldChip>{textoDePontos(visao.eu.pontos)} no total</WorldChip>
            <WorldChip>{rotuloDaPosicao(visao.eu.posicao, visao.eu.participantes)}</WorldChip>
          </div>
        </WorldPaper>
      )}
      <div className={`av-palco${aberta ? '' : ' is-fechada'}`}>
        <div className="bq-marq">
          <div className={`bq-board gw-swap s${pergunta.indice % 2}`}>
            <div className="bq-top">
              <span className="gw-k">Pergunta {pergunta.indice + 1} de {visao.total}</span>
            </div>
            <h1 className="bq-q">{pergunta.texto}</h1>
          </div>
        </div>
        {aberta && (
          <div className="bq-score">
            <div className={segundos <= 5 ? 'low' : undefined} role="timer" aria-label={`${segundos} segundos restantes`}><small>Tempo</small><b>{segundos}</b><span>segundos</span></div>
          </div>
        )}
      </div>
      <p className="av-aviso" aria-live="polite">{fala}</p>
      <div className="bq-pods" role="group" aria-label="Respostas" data-count={pergunta.alternativas.length}>
        {pergunta.alternativas.map((alternativa, indice) => {
          const certa = resultado ? resultado.correta === indice : false;
          const classes = ['bq-pod', `p${indice % 4}`, aberta && escolhida === indice ? 'hit' : '', certa ? 'is-certa' : '', !aberta && escolhida === indice ? 'is-minha' : '', resultado && !certa && escolhida !== indice ? 'is-apagada' : ''];
          return (
            <button type="button" key={indice} className={classes.filter(Boolean).join(' ')} disabled={travada} aria-pressed={escolhida === indice} onClick={() => onResponder(indice)} aria-label={`Resposta ${LETRAS[indice] ?? indice + 1}: ${alternativa}${certa ? ' (a certa)' : ''}${escolhida === indice ? ' (sua resposta)' : ''}`}>
              <b aria-hidden="true">{LETRAS[indice] ?? indice + 1}</b>
              <span>{alternativa}</span>
              {certa && <small className="av-pod-marca" aria-hidden="true">A certa</small>}
              {!certa && !aberta && escolhida === indice && <small className="av-pod-marca" aria-hidden="true">Sua resposta</small>}
            </button>
          );
        })}
      </div>
    </>
  );
}

function Final({ visao, onExit }: { visao: VisaoAluno; onExit: () => void }) {
  return (
    <WorldResult title="Fim de jogo!" kicker="Sala ao vivo" score={visao.eu.pontos} xpText={rotuloDaPosicao(visao.eu.posicao, visao.eu.participantes)} guide={mensagemFinal(visao.eu.posicao)} onExit={onExit}>
      <p className="gw-k">{visao.fonte_titulo}</p>
      <p>Você acertou {visao.eu.acertos} de {visao.total} {visao.total === 1 ? 'pergunta' : 'perguntas'}.</p>
    </WorldResult>
  );
}

/** Aluno na sala ao vivo: código, espera, alternativas grandes, feedback depois de fechar e a posição final. Sem XP. */
export function AoVivoAluno({ onExit }: { onExit: () => void }) {
  const sala = useSalaAluno();
  const { visao, etapa } = sala;
  const segundos = useContagem(visao, sala.recebidoEm);
  const sair = () => { sala.sair(); onExit(); };
  const chip = visao && visao.fase !== 'lobby' && visao.fase !== 'encerrada'
    ? <><span>Pergunta {visao.indice + 1} de {visao.total}</span><WorldFlags total={visao.total} done={visao.fase === 'pergunta' ? visao.indice : visao.indice + 1} /></>
    : visao ? <span>{visao.apelido}</span> : undefined;
  return (
    <GameWorld world="quiz" title="Sala ao vivo" artwork={ARTWORK} onExit={sair} className="bq av" deco={<PalcoDecoracao />} celebrate={visao?.fase === 'encerrada'} chip={chip}>
      {etapa === 'codigo' && <Entrada inicial={sala.tentado} erro={sala.erro} onEntrar={sala.entrar} onExit={sair} />}
      {etapa === 'entrando' && <WorldState title="Entrando na sala" description="Só um instante…" />}
      {etapa === 'removido' && (
        <WorldState tone="empty" title="Você saiu da sala" description="O professor tirou você desta sala. Se foi engano, peça para ele e entre de novo com o código." onExit={onExit}>
          <WorldButton variant="play" onClick={sala.recomecar}>Digitar o código</WorldButton>
        </WorldState>
      )}
      {etapa === 'sala' && visao && !sala.conectado && visao.fase !== 'encerrada' && <p className="av-aviso" role="status">A internet piscou. Reconectando…</p>}
      {etapa === 'sala' && visao?.fase === 'lobby' && <Espera visao={visao} />}
      {etapa === 'sala' && visao && (visao.fase === 'pergunta' || visao.fase === 'resultado' || visao.fase === 'placar') && <Pergunta visao={visao} segundos={segundos} erro={sala.erro} enviando={sala.enviando} onResponder={(indice) => void sala.responder(indice)} />}
      {etapa === 'sala' && visao?.fase === 'encerrada' && <Final visao={visao} onExit={sair} />}
    </GameWorld>
  );
}
