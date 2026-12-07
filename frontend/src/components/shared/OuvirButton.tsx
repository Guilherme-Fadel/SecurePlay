import { useEffect, useId, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { useAcessibilidade } from '@/contexts/AcessibilidadeContext';
import { coletarTrechos, leitorGlobal } from '@/lib/leituraVoz';
import { cn } from '@/lib/utils';
import { OuvirIcon, PararLeituraIcon } from './AppRailIcons';

type Alvo = RefObject<Element | null>;

interface OuvirButtonProps {
  /** Contêiner(es) com os elementos marcados com `data-ouvir`, lidos na ordem dada. */
  alvo: Alvo | Alvo[];
  /** O que vai ser lido, para o nome acessível: "Ouvir a pergunta". */
  descricao: string;
  /** Muda quando o conteúdo troca (outra pergunta, outra etapa): a leitura para. */
  chave?: string | number;
  /** Fundo do botão: azul da marca/escola ou papel claro fixo (jogos). */
  sobre?: 'primaria' | 'papel';
  className?: string;
}

const semAssinatura = () => () => undefined;

/** Os botões de ouvir aparecem (opção ligada e navegador com Web Speech API)? */
export function useOuvirDisponivel(): boolean {
  const { prefs, vozDisponivel } = useAcessibilidade();
  return vozDisponivel && prefs.leitura_voz;
}

/**
 * "Ouvir": lê em voz alta, com a voz do navegador, o texto marcado em `alvo`.
 * Só aparece com "Ler em voz alta" ligado e Web Speech API disponível. Para ao
 * desmontar (troca de etapa ou de página) e quando `chave` muda.
 */
export function OuvirButton({ alvo, descricao, chave, sobre, className }: OuvirButtonProps) {
  const { prefs, vozDisponivel } = useAcessibilidade();
  const id = useId();
  const leitor = vozDisponivel ? leitorGlobal() : null;
  const ativo = useSyncExternalStore(leitor?.assinar ?? semAssinatura, () => leitor?.ativo() ?? null, () => null);
  const lendo = ativo === id;

  useEffect(() => () => {
    if (leitor?.ativo() === id) leitor.parar();
  }, [leitor, id, chave]);

  if (!leitor || !prefs.leitura_voz) return null;

  const alternar = () => {
    if (lendo) {
      leitor.parar();
      return;
    }
    const raizes = (Array.isArray(alvo) ? alvo : [alvo]).map((ref) => ref.current).filter((raiz): raiz is Element => Boolean(raiz));
    leitor.falar(id, raizes.flatMap((raiz) => coletarTrechos(raiz)));
  };

  return (
    <button
      type="button"
      className={cn('sp-ouvir', lendo && 'is-lendo', sobre && `is-on-${sobre === 'primaria' ? 'primary' : 'paper'}`, className)}
      aria-label={lendo ? 'Parar a leitura' : `Ouvir ${descricao}`}
      onClick={alternar}
    >
      {lendo ? <PararLeituraIcon /> : <OuvirIcon />}
      <span aria-hidden="true">{lendo ? 'Parar' : 'Ouvir'}</span>
    </button>
  );
}

/**
 * Título com o "Ouvir" ao lado. Com a leitura desligada, devolve só o título,
 * sem o invólucro: a composição da tela fica igual à de antes.
 */
export function LinhaOuvir({ children, className, ...botao }: OuvirButtonProps & { children: ReactNode }) {
  const disponivel = useOuvirDisponivel();
  if (!disponivel) return <>{children}</>;
  return (
    <div className={cn('sp-ouvir-linha', className)}>
      {children}
      <OuvirButton {...botao} />
    </div>
  );
}
