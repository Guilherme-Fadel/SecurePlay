import { useEffect, useId, useSyncExternalStore, type RefObject } from 'react';
import { useAcessibilidade } from '@/contexts/AcessibilidadeContext';
import { coletarTrechos, leitorGlobal } from '@/lib/leituraVoz';
import { cn } from '@/lib/utils';
import { OuvirIcon, PararLeituraIcon } from './AppRailIcons';

interface OuvirButtonProps {
  /** Contêiner com os elementos marcados com `data-ouvir`. */
  alvo: RefObject<Element | null>;
  /** O que vai ser lido, para o nome acessível: "Ouvir a pergunta". */
  descricao: string;
  /** Muda quando o conteúdo troca (outra pergunta, outra etapa): a leitura para. */
  chave?: string | number;
  /** Botão sobre o azul da marca/escola. */
  sobrePrimaria?: boolean;
  className?: string;
}

const semAssinatura = () => () => undefined;

/**
 * "Ouvir": lê em voz alta, com a voz do navegador, o texto marcado em `alvo`.
 * Só aparece com "Ler em voz alta" ligado e Web Speech API disponível. Para ao
 * desmontar (troca de etapa ou de página) e quando `chave` muda.
 */
export function OuvirButton({ alvo, descricao, chave, sobrePrimaria, className }: OuvirButtonProps) {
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
    const raiz = alvo.current;
    if (raiz) leitor.falar(id, coletarTrechos(raiz));
  };

  return (
    <button
      type="button"
      className={cn('sp-ouvir', lendo && 'is-lendo', sobrePrimaria && 'is-on-primary', className)}
      aria-label={lendo ? 'Parar a leitura' : `Ouvir ${descricao}`}
      onClick={alternar}
    >
      {lendo ? <PararLeituraIcon /> : <OuvirIcon />}
      <span aria-hidden="true">{lendo ? 'Parar' : 'Ouvir'}</span>
    </button>
  );
}
