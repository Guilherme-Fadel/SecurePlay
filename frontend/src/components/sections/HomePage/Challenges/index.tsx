import { useState, useMemo, useEffect, useCallback } from 'react';
import '@/styles/game-deck.css';
import { CHILD_GAME_COPY, type GameCardData } from './games';
import { GameDeck } from './GameDeck';
import { GameDeckMessage, GameDeckSkeleton } from './GameDeckStates';
import { TokenCoins } from './TokenCoins';
import { PalavraSecreta } from './games/PalavraSecreta';
import { QuizBlitz } from './games/QuizBlitz';
import { PhishingHunt } from './games/PhishingHunt';
import { DataClassify } from './games/DataClassify';
import { useArcadeGames, useTokens } from '@/hooks/useArcade';
import { getChallengeArtwork } from '@/lib/challengeArtwork';
import type { TokenState } from '@/services/arcade';
import { useCompanyFeatures } from '@/hooks/useCompanyFeatures';
import { useCurrentUserContext } from '@/contexts/CurrentUserContext';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AoVivoAluno } from '@/components/aoVivo/AoVivoAluno';
import { codigoGuardado } from '@/components/aoVivo/useSalaAluno';
import { useLocation, useNavigate } from 'react-router-dom';

/** Sala ao vivo aberta pelo cartão da Home (estado da navegação) ou pelo botão do cabeçalho. */
function useSalaAoVivo() {
    const location = useLocation();
    const navigate = useNavigate();
    const pedida = (location.state as { aoVivo?: boolean } | null)?.aoVivo === true;
    // Recarregou a página no meio da sala: volta direto para ela.
    const [aberta, setAberta] = useState(() => pedida || codigoGuardado() !== null);
    useEffect(() => {
      if (!pedida) return;
      setAberta(true);
      // Limpa o pedido: voltar e recarregar a página não reabre a sala.
      navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
    }, [pedida, navigate, location.pathname, location.search]);
    return { aberta, abrir: () => setAberta(true), fechar: () => setAberta(false) };
}

export function Challenges() {
    const aoVivo = useSalaAoVivo();
    const [voltouDaSala, setVoltouDaSala] = useState(false);
    if (aoVivo.aberta) {
        return <AoVivoAluno onExit={() => {
                setVoltouDaSala(true);
                aoVivo.fechar();
            }}/>;
    }
    return <GameCatalog onAoVivo={aoVivo.abrir} focusOnMount={voltouDaSala}/>;
}

function GameCatalog({ onAoVivo, focusOnMount }: { onAoVivo: () => void; focusOnMount: boolean }) {
    const features = useCompanyFeatures();
    const [active, setActive] = useState<string | null>(null);
    useEffect(() => {
      if (active && !features.games.some((slug) => slug === active)) setActive(null);
    }, [active, features.games]);
    const [focusedSlug, setFocusedSlug] = useState<string | null>(null);
    const { games: apiGames, loading: gamesLoading, error: gamesError, refetch } = useArcadeGames();
    const { tokens, secondsLeft, reload, setFromServer } = useTokens();
    const catalogGames = useMemo<GameCardData[]>(() => {
        return apiGames
          .filter((game) => features.games.some((slug) => slug === game.slug))
          .map((g) => ({
            id: g.slug,
            title: CHILD_GAME_COPY[g.slug]?.title ?? g.title,
            description: CHILD_GAME_COPY[g.slug]?.description ?? g.description,
            image: getChallengeArtwork(g.image, g.slug),
            xp: g.xp,
            status: g.status,
            tag: CHILD_GAME_COPY[g.slug]?.tag ?? g.tag,
            gameType: g.gameType,
            roundSize: g.roundSize,
            roundSeconds: g.roundSeconds,
            nivel: g.nivel,
          }));
    }, [apiGames, features.games]);
    // Estável: o GameDeck é memo e não re-renderiza a cada segundo do relógio de fichas.
    const handlePlay = useCallback((game: GameCardData) => {
        setFocusedSlug(game.id);
        setActive(game.id);
    }, []);
    const [returning, setReturning] = useState(focusOnMount);
    const exit = () => {
        setReturning(true);
        setActive(null);
    };
    // Fim da partida: fichas do servidor e catálogo de novo (nível e parâmetros podem ter mudado).
    const finishRun = (t: TokenState | null) => {
        if (t)
            setFromServer(t);
        refetch();
    };
    const activeGame = features.games.some((slug) => slug === active) ? active : null;
    if (activeGame === 'termotech') {
        return <PalavraSecretaSession onExit={() => {
                refetch();
                exit();
            }} xp={xpOf(catalogGames, 'termotech')}/>;
    }
    if (activeGame === 'quiz-relampago') {
        return (<QuizBlitz xp={xpOf(catalogGames, 'quiz-relampago')} roundSize={roundSizeOf(catalogGames, 'quiz-relampago')} nivel={gameOf(catalogGames, 'quiz-relampago')?.nivel} roundSeconds={gameOf(catalogGames, 'quiz-relampago')?.roundSeconds} onExit={() => {
                reload();
                refetch();
                exit();
            }} onFinished={finishRun}/>);
    }
    if (activeGame === 'caca-phishing') {
        return (<PhishingHunt xp={xpOf(catalogGames, 'caca-phishing')} roundSize={roundSizeOf(catalogGames, 'caca-phishing')} nivel={gameOf(catalogGames, 'caca-phishing')?.nivel} onExit={() => {
                reload();
                refetch();
                exit();
            }} onFinished={finishRun}/>);
    }
    if (activeGame === 'classificacao-dados') {
        return (<DataClassify xp={xpOf(catalogGames, 'classificacao-dados')} roundSize={roundSizeOf(catalogGames, 'classificacao-dados')} nivel={gameOf(catalogGames, 'classificacao-dados')?.nivel} onExit={() => {
                reload();
                refetch();
                exit();
            }} onFinished={finishRun}/>);
    }
    return (<div className="deck-v">
      <header className="dk-head">
        <div>
          <h1 className="dk-display">Jogos</h1>
          <p className="dk-lead">Descubra pistas, proteja seus segredos e treine o que aprendeu nas aulas.</p>
        </div>
        <div className="dk-head-side">
          <AppButton variant="chunky" tone="blue" size="sm" onClick={onAoVivo}>Entrar na sala ao vivo</AppButton>
          <TokenCoins tokens={tokens} secondsLeft={secondsLeft}/>
        </div>
      </header>

      {gamesLoading && catalogGames.length === 0 ? (<GameDeckSkeleton />)
        : gamesError && catalogGames.length === 0 ? (<GameDeckMessage kind="error" onRetry={refetch}/>)
        : catalogGames.length === 0 ? (<GameDeckMessage kind="empty"/>)
        : (<GameDeck games={catalogGames} tokens={tokens} onPlay={handlePlay} initialSlug={focusedSlug} onFocusChange={setFocusedSlug} focusOnMount={returning}/>)}
    </div>);
}

function PalavraSecretaSession({ onExit, xp }: { onExit: () => void; xp?: number }) {
    const { user } = useCurrentUserContext();
    const userId = user?.userId ?? null;
    return <PalavraSecreta key={userId ?? 'anonymous'} userId={userId} xp={xp} onExit={onExit}/>;
}

function gameOf(games: GameCardData[], slug: string): GameCardData | undefined {
    return games.find((game) => game.id === slug);
}

function roundSizeOf(games: GameCardData[], slug: string): number | undefined {
    return games.find((game) => game.id === slug)?.roundSize;
}

function xpOf(games: GameCardData[], slug: string): number | undefined {
    return games.find((game) => game.id === slug)?.xp;
}
