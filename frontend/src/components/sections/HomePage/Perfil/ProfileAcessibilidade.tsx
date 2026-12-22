import { useEffect, useId, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useLocation } from 'react-router-dom';
import { useAcessibilidade } from '@/contexts/AcessibilidadeContext';
import { ACESSIBILIDADE_ANCORA, TAMANHOS_TEXTO, type PreferenciasAcessibilidade } from '@/lib/acessibilidade';
import { cn } from '@/lib/utils';

type Interruptor = 'alto_contraste' | 'menos_animacoes' | 'fonte_leitura' | 'leitura_voz';

const OPCOES: ReadonlyArray<{ chave: Interruptor; titulo: string; descricao: string }> = [
  { chave: 'alto_contraste', titulo: 'Alto contraste', descricao: 'Textos e bordas mais fortes, no tema claro e no escuro.' },
  { chave: 'menos_animacoes', titulo: 'Menos animações', descricao: 'Tira movimentos e efeitos das telas e dos jogos.' },
  { chave: 'fonte_leitura', titulo: 'Fonte para leitura fácil', descricao: 'Letras mais abertas e mais espaço entre as palavras.' },
  { chave: 'leitura_voz', titulo: 'Ler em voz alta', descricao: 'Mostra o botão Ouvir nas aulas, no quiz, nos jogos e nas tarefas.' },
];

/** Bloco "Acessibilidade" do perfil: vale na hora e fica salvo na conta. */
export function ProfileAcessibilidade() {
  const { prefs, atualizar, vozDisponivel } = useAcessibilidade();
  const aparelhoReduz = useReducedMotion() === true;
  const [aviso, setAviso] = useState<{ texto: string; erro?: boolean } | null>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const location = useLocation();
  const nomeTamanho = useId();

  // Atalho do menu da conta (/perfil#acessibilidade): rola até o bloco e põe o foco no título.
  useEffect(() => {
    if (location.hash !== `#${ACESSIBILIDADE_ANCORA}`) return;
    tituloRef.current?.scrollIntoView({ block: 'start' });
    tituloRef.current?.focus({ preventScroll: true });
  }, [location.hash, location.key]);

  const mudar = (parcial: Partial<PreferenciasAcessibilidade>) => {
    setAviso(null);
    void atualizar(parcial).then((salvo) => setAviso(salvo
      ? { texto: 'Pronto, salvo na sua conta.' }
      : { texto: 'Não deu para salvar na sua conta agora. Neste aparelho já está valendo.', erro: true }));
  };

  const opcoes = OPCOES.filter((opcao) => opcao.chave !== 'leitura_voz' || vozDisponivel);

  return (
    <section id={ACESSIBILIDADE_ANCORA} className="pv-card pv-a11y" aria-labelledby="pv-a11y-title">
      <header className="pv-card-head">
        <p className="pv-eyebrow">Leitura e tela</p>
        <h2 id="pv-a11y-title" ref={tituloRef} tabIndex={-1} className="pv-display pv-card-title">Acessibilidade</h2>
      </header>
      <div className="pv-card-body">
        <fieldset className="pv-a11y-sizes">
          <legend className="pv-fact-label">Tamanho do texto</legend>
          <div className="pv-a11y-size-list">
            {TAMANHOS_TEXTO.map(({ nivel, rotulo }) => (
              <label key={nivel} className={cn('pv-a11y-size', prefs.texto === nivel && 'is-on')}>
                <input type="radio" name={nomeTamanho} value={nivel} checked={prefs.texto === nivel} onChange={() => mudar({ texto: nivel })} />
                <span className={`pv-a11y-size-sample is-${nivel}`} aria-hidden="true">A</span>
                <span>{rotulo}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <ul className="pv-a11y-options">
          {opcoes.map(({ chave, titulo, descricao }) => {
            const travado = chave === 'menos_animacoes' && aparelhoReduz;
            const ligado = travado || prefs[chave];
            return (
              <li key={chave}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={ligado}
                  aria-describedby={`pv-a11y-${chave}-desc`}
                  aria-disabled={travado || undefined}
                  className={cn('pv-a11y-option', ligado && 'is-on', travado && 'is-locked')}
                  onClick={() => { if (!travado) mudar({ [chave]: !prefs[chave] }); }}
                >
                  <span className="pv-a11y-option-copy">
                    <strong>{titulo}</strong>
                    <small id={`pv-a11y-${chave}-desc`}>{travado ? 'Seu aparelho já pede menos animações, então ela fica ligada.' : descricao}</small>
                  </span>
                  <span className="pv-a11y-switch" aria-hidden="true"><span /></span>
                </button>
              </li>
            );
          })}
        </ul>
        {!vozDisponivel && <p className="pv-muted">Este navegador não tem leitura em voz alta.</p>}
        <p className={cn('pv-copy-status', aviso?.erro && 'is-error')} role="status">{aviso?.texto ?? ''}</p>
      </div>
    </section>
  );
}
