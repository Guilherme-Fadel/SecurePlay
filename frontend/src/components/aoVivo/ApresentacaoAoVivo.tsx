import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getChallengeArtwork } from '@/lib/challengeArtwork';
import type { VisaoProfessor } from '@/services/aoVivo';
import { WorldButton, WorldChip, WorldConfetti, WorldFlags, WorldState } from '@/components/sections/HomePage/Challenges/world';
import { ArrowLeft } from '@/components/sections/HomePage/Challenges/world/GameIcons';
import { codigoEspacado } from './aoVivoModel';
import { LobbyTelao, PerguntaTelao, PlacarTelao } from './ApresentacaoPartes';
import { PalcoDecoracao } from './PalcoDecoracao';
import { useApresentacao, type ComandoAoVivo } from './useApresentacao';
import { useContagem } from './useContagem';
import '@/styles/game-worlds.css';
import '@/styles/games/quiz.css';
import '@/styles/games/ao-vivo.css';

const ARTWORK = getChallengeArtwork(null, 'quiz-relampago');

function useTelaCheia() {
  const [cheia, setCheia] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const mudar = () => setCheia(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', mudar);
    return () => document.removeEventListener('fullscreenchange', mudar);
  }, []);
  const disponivel = typeof document.documentElement.requestFullscreen === 'function' && document.fullscreenEnabled !== false;
  const alternar = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  };
  return { cheia, disponivel, alternar };
}

/** Botões de avançar o jogo, conforme a fase. */
function Acoes({ visao, ocupado, onComando, volta }: { visao: VisaoProfessor; ocupado: boolean; onComando: (comando: ComandoAoVivo) => void; volta: string }) {
  const { fase, ultima } = visao.sala;
  const navigate = useNavigate();
  if (fase === 'lobby') return null;
  if (fase === 'encerrada')
    return <div className="av-acoes"><WorldButton variant="play" onClick={() => navigate(volta)}>Voltar à turma</WorldButton></div>;
  const seguir = ultima
    ? <WorldButton variant={fase === 'placar' ? 'play' : 'ghost'} disabled={ocupado} onClick={() => onComando('encerrar')}>Encerrar e ver o pódio</WorldButton>
    : <WorldButton variant={fase === 'placar' ? 'play' : 'ghost'} disabled={ocupado} onClick={() => onComando('proxima')}>Próxima pergunta</WorldButton>;
  return (
    <div className="av-acoes">
      {fase === 'pergunta' && <WorldButton variant="ghost" disabled={ocupado} onClick={() => onComando('fechar')}>Fechar pergunta agora</WorldButton>}
      {fase === 'resultado' && <WorldButton variant="play" disabled={ocupado} onClick={() => onComando('placar')}>Ver placar</WorldButton>}
      {(fase === 'resultado' || fase === 'placar') && seguir}
    </div>
  );
}

function Barra({ visao, conectado, ocupado, volta, onEncerrar }: { visao: VisaoProfessor | null; conectado: boolean; ocupado: boolean; volta: string; onEncerrar: () => void }) {
  const tela = useTelaCheia();
  const [confirmando, setConfirmando] = useState(false);
  const sala = visao?.sala;
  const emJogo = sala && sala.fase !== 'lobby' && sala.fase !== 'encerrada';
  return (
    <header className="gw-hud">
      <Link className="gw-icbtn" to={volta} aria-label="Sair da apresentação e voltar à turma"><ArrowLeft size={22} strokeWidth={2.6} aria-hidden="true" /></Link>
      <div className="gw-sign">
        <img src={ARTWORK} alt="" width={46} height={46} />
        <span className="gw-disp">Ao vivo</span>
      </div>
      <span className="gw-sp" />
      {!conectado && <WorldChip role="status">Reconectando…</WorldChip>}
      {emJogo && <WorldChip><span>Pergunta {sala.indice + 1} de {sala.total}</span><WorldFlags total={sala.total} done={sala.fase === 'pergunta' ? sala.indice : sala.indice + 1} /></WorldChip>}
      {sala && sala.fase !== 'lobby' && sala.fase !== 'encerrada' && <WorldChip>Código {codigoEspacado(sala.codigo)}</WorldChip>}
      {tela.disponivel && <WorldButton variant="ghost" size="sm" onClick={tela.alternar}>{tela.cheia ? 'Sair da tela cheia' : 'Tela cheia'}</WorldButton>}
      {sala && sala.fase !== 'encerrada' && (confirmando
        ? <>
          <WorldButton variant="sus" size="sm" disabled={ocupado} onClick={() => { setConfirmando(false); onEncerrar(); }}>Encerrar agora</WorldButton>
          <WorldButton variant="ghost" size="sm" onClick={() => setConfirmando(false)}>Continuar</WorldButton>
        </>
        : <WorldButton variant="ghost" size="sm" disabled={ocupado} onClick={() => setConfirmando(true)}>Encerrar sala</WorldButton>)}
    </header>
  );
}

/** Tela de apresentação (projetor): lobby com código, pergunta com contagem, distribuição, placar e pódio. */
export function ApresentacaoAoVivo({ salaId, volta }: { salaId: string | null; volta: string }) {
  const navigate = useNavigate();
  const sala = useApresentacao(salaId);
  const { visao } = sala;
  const segundos = useContagem(visao?.sala ?? null, sala.recebidoEm);
  const fase = visao?.sala.fase;
  const erroFatal = salaId ? sala.erroFatal : 'O endereço desta sala não é válido.';
  return (
    <div className="gw gw--quiz bq av av-tela">
      <div className="gw-deco" aria-hidden="true">
        <PalcoDecoracao />
        {fase === 'encerrada' && <WorldConfetti />}
      </div>
      <Barra visao={visao} conectado={sala.conectado} ocupado={sala.ocupado} volta={volta} onEncerrar={() => void sala.comandar('encerrar')} />
      <main className="gw-main">
        {sala.erro && <p className="av-aviso" role="alert">{sala.erro}</p>}
        {erroFatal ? (
          <WorldState tone="error" title="Não deu para abrir a sala" description={erroFatal}>
            <WorldButton variant="play" onClick={() => navigate(volta)}>Voltar à turma</WorldButton>
          </WorldState>
        ) : !visao ? (
          <WorldState title="Abrindo a sala" description="Conectando a tela de apresentação…" />
        ) : (
          <>
            {fase === 'lobby' && <LobbyTelao visao={visao} ocupado={sala.ocupado} onRemover={(id) => void sala.remover(id)} onIniciar={() => void sala.comandar('iniciar')} />}
            {(fase === 'pergunta' || fase === 'resultado') && <PerguntaTelao visao={visao} segundos={segundos} />}
            {(fase === 'placar' || fase === 'encerrada') && <PlacarTelao visao={visao} final={fase === 'encerrada'} />}
            <Acoes visao={visao} ocupado={sala.ocupado} onComando={(comando) => void sala.comandar(comando)} volta={volta} />
          </>
        )}
      </main>
    </div>
  );
}
