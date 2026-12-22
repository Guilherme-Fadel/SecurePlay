import { useState } from 'react';
import type { VisaoProfessor } from '@/services/aoVivo';
import { WorldButton, WorldGuide, WorldPaper } from '@/components/sections/HomePage/Challenges/world';
import { X } from '@/components/sections/HomePage/Challenges/world/GameIcons';
import { LETRAS, codigoEspacado, larguraDaBarra, percentualDeAcerto, textoDePontos } from './aoVivoModel';

type Participante = VisaoProfessor['participantes'][number];

function Aluno({ participante, ocupado, onRemover }: { participante: Participante; ocupado: boolean; onRemover: (id: number) => void }) {
  const [confirmando, setConfirmando] = useState(false);
  if (confirmando)
    return (
      <li className="av-aluno">
        <span>Tirar {participante.apelido}?</span>
        <WorldButton variant="sus" size="sm" disabled={ocupado} onClick={() => onRemover(participante.id)}>Tirar</WorldButton>
        <WorldButton variant="ghost" size="sm" onClick={() => setConfirmando(false)}>Não</WorldButton>
      </li>
    );
  return (
    <li className="av-aluno">
      <span>{participante.apelido}</span>
      <button type="button" aria-label={`Tirar ${participante.apelido} da sala`} disabled={ocupado} onClick={() => setConfirmando(true)}>
        <X size={14} strokeWidth={3.4} aria-hidden="true" />
      </button>
    </li>
  );
}

/** Lobby no projetor: código bem grande, onde entrar e os apelidos de quem já entrou. */
export function LobbyTelao({ visao, ocupado, onRemover, onIniciar }: { visao: VisaoProfessor; ocupado: boolean; onRemover: (id: number) => void; onIniciar: () => void }) {
  const { sala, participantes } = visao;
  const total = participantes.length;
  const host = window.location.host;
  return (
    <div className="av-lobby">
      <WorldPaper>
        <p className="gw-k">{sala.fonte_titulo} · {sala.total} {sala.total === 1 ? 'pergunta' : 'perguntas'} · {sala.tempo_segundos} s cada</p>
        <h1 className="gw-disp av-titulo">Entre na sala!</h1>
        <p className="av-onde">Abra <strong>{host}</strong>, vá em <strong>Jogos</strong> e toque em <strong>Entrar na sala ao vivo</strong>. Digite o código:</p>
        <span className="av-codigo" aria-label={`Código ${sala.codigo.split('').join(' ')}`}>{codigoEspacado(sala.codigo)}</span>
        <WorldGuide text="Quem responder certo e rápido ganha mais pontos!" />
      </WorldPaper>
      <WorldPaper>
        <p className="gw-k">Na sala</p>
        <h2 className="gw-disp av-titulo" aria-live="polite">{total} {total === 1 ? 'aluno' : 'alunos'}</h2>
        {total === 0
          ? <p className="av-vazio">Ninguém entrou ainda. Os apelidos aparecem aqui.</p>
          : <ul className="av-alunos" aria-label="Alunos na sala">{participantes.map((participante) => <Aluno key={participante.id} participante={participante} ocupado={ocupado} onRemover={onRemover} />)}</ul>}
        <div className="av-cta">
          <WorldButton variant="play" disabled={total === 0 || ocupado} onClick={onIniciar}>Começar o quiz</WorldButton>
        </div>
      </WorldPaper>
    </div>
  );
}

/** Pergunta no telão: aberta (com contagem) ou fechada (a certa em verde e quantos escolheram cada uma). */
export function PerguntaTelao({ visao, segundos }: { visao: VisaoProfessor; segundos: number }) {
  const { sala, pergunta, resultado } = visao;
  if (!pergunta) return null;
  const aberta = sala.fase === 'pergunta';
  const presentes = visao.participantes.length;
  return (
    <>
      <div className="av-palco">
        <div className="bq-marq">
          <div className={`bq-board gw-swap s${pergunta.indice % 2}`}>
            <div className="bq-top"><span className="gw-k">Pergunta {pergunta.indice + 1} de {sala.total}</span></div>
            <h1 className="bq-q">{pergunta.texto}</h1>
          </div>
        </div>
        <div className="bq-score">
          {aberta
            ? <div className={segundos <= 5 ? 'low' : undefined} role="timer" aria-label={`${segundos} segundos restantes`}><small>Tempo</small><b>{segundos}</b><span>segundos</span></div>
            : <div><small>Acertaram</small><b>{resultado?.acertos ?? 0}</b><span>de {resultado?.respostas ?? 0}</span></div>}
          {aberta && <div><small>Respostas</small><b>{visao.respondidas}</b><span>de {presentes}</span></div>}
        </div>
      </div>
      <div className="bq-pods" data-count={pergunta.alternativas.length}>
        {pergunta.alternativas.map((alternativa, indice) => {
          const certa = resultado?.correta === indice;
          const votos = resultado?.distribuicao[indice] ?? 0;
          const classes = ['bq-pod', 'is-fixo', `p${indice % 4}`, certa ? 'is-certa' : '', resultado && !certa ? 'is-apagada' : ''];
          return (
            <div key={indice} className={classes.filter(Boolean).join(' ')} aria-label={`${LETRAS[indice] ?? indice + 1}: ${alternativa}${resultado ? ` · ${votos} ${votos === 1 ? 'resposta' : 'respostas'}${certa ? ' · a certa' : ''}` : ''}`}>
              <b aria-hidden="true">{LETRAS[indice] ?? indice + 1}</b>
              <span aria-hidden="true">{alternativa}</span>
              {resultado && (
                <div className="av-barra" aria-hidden="true">
                  <span><i style={{ width: `${larguraDaBarra(votos, resultado.distribuicao)}%` }} /></span>
                  <strong>{votos}</strong>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {resultado && <p className="av-resumo">{resultado.respostas === 0 ? 'Ninguém respondeu desta vez.' : `${percentualDeAcerto(resultado.acertos, resultado.respostas)}% de acerto nesta pergunta.`}</p>}
    </>
  );
}

/** Top 5 por apelido (placar entre perguntas e pódio final). */
export function PlacarTelao({ visao, final }: { visao: VisaoProfessor; final: boolean }) {
  return (
    <div className="av-placar-wrap">
      <WorldPaper>
        <p className="gw-k">{final ? `${visao.sala.fonte_titulo} · fim de jogo` : `Depois da pergunta ${visao.sala.indice + 1} de ${visao.sala.total}`}</p>
        <h1 className="gw-disp av-titulo">{final ? 'Pódio final' : 'Placar'}</h1>
        {visao.placar.length === 0
          ? <p className="av-vazio">Ninguém pontuou ainda.</p>
          : <ol className="av-placar">
            {visao.placar.map((linha) => (
              <li key={`${linha.posicao}-${linha.apelido}`}>
                <b>{linha.posicao}º</b>
                <span>{linha.apelido}</span>
                <small>{textoDePontos(linha.pontos)}</small>
              </li>
            ))}
          </ol>}
        <WorldGuide text={final ? 'Parabéns, turma! Todo mundo aprendeu um pouco mais hoje.' : 'Ainda dá tempo de virar o jogo!'} />
      </WorldPaper>
    </div>
  );
}
