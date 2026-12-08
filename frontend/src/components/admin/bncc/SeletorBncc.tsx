import { useEffect, useId, useState } from 'react';
import { AppSearchInput } from '@/components/ui/forms/AppSearchInput';
import { BNCC_POR_AULA, anosDaHabilidade, listarHabilidades, type HabilidadeBncc } from '@/services/bncc';
import type { Pagina } from '@/services/jogosAdmin';
import './bncc.css';

const ESPERA_MS = 250;

interface SeletorBnccProps {
  /** Rótulo do campo ("Habilidades da BNCC"). */
  rotulo: string;
  ajuda?: string;
  selecionadas: HabilidadeBncc[];
  onChange: (lista: HabilidadeBncc[]) => void;
  disabled?: boolean;
  /** Fonte da busca; padrão: catálogo do console da plataforma. */
  buscar?: (busca: string, page: number) => Promise<Pagina<HabilidadeBncc>>;
}

/**
 * Seleção múltipla do catálogo da BNCC, com busca por código, descrição ou eixo; até 10.
 * Só habilidades ativas aparecem na busca; uma já marcada e depois desativada continua na lista até ser removida.
 */
export function SeletorBncc({ rotulo, ajuda, selecionadas, onChange, disabled = false, buscar = listarHabilidades }: SeletorBnccProps) {
  const id = useId();
  const [busca, setBusca] = useState('');
  const [resultados, setResultados] = useState<HabilidadeBncc[] | null>(null);
  const [erro, setErro] = useState(false);
  const cheio = selecionadas.length >= BNCC_POR_AULA;
  const marcadas = new Set(selecionadas.map((h) => h.id));

  useEffect(() => {
    let ativo = true;
    const timer = window.setTimeout(() => {
      buscar(busca, 1).then(
        (pagina) => { if (ativo) { setResultados(pagina.items); setErro(false); } },
        () => { if (ativo) setErro(true); },
      );
    }, ESPERA_MS);
    return () => { ativo = false; window.clearTimeout(timer); };
  }, [busca, buscar]);

  const alternar = (h: HabilidadeBncc) => {
    if (marcadas.has(h.id)) onChange(selecionadas.filter((s) => s.id !== h.id));
    else if (!cheio) onChange([...selecionadas, h]);
  };

  return <fieldset className="bncc-seletor" disabled={disabled} aria-describedby={`${id}-contagem`}>
    <legend>{rotulo}</legend>
    {ajuda && <small>{ajuda}</small>}
    {selecionadas.length > 0 && <ul className="bncc-marcadas" aria-label="Marcadas">
      {selecionadas.map((h) => <li key={h.id} className={h.ativo ? undefined : 'is-inativa'}>
        <span><strong>{h.codigo}</strong> {h.descricao}{h.ativo ? '' : ' (desativada no catálogo)'}</span>
        <button type="button" className="aula-link" aria-label={`Remover ${h.codigo}`} onClick={() => alternar(h)}>Remover</button>
      </li>)}
    </ul>}
    <p id={`${id}-contagem`} className="bncc-contagem" role="status">{selecionadas.length} de {BNCC_POR_AULA}{cheio ? ' · limite atingido' : ''}</p>
    <AppSearchInput label={`Buscar em ${rotulo}`} placeholder="Buscar por código, descrição ou eixo" value={busca} maxLength={80} onChange={(event) => setBusca(event.target.value)} />
    {erro ? <p className="bncc-vazio" role="alert">Não foi possível buscar no catálogo.</p>
      : resultados && (resultados.length === 0 ? <p className="bncc-vazio">Nada encontrado no catálogo.</p>
        : <ul className="bncc-resultados">
          {resultados.map((h) => {
            const marcada = marcadas.has(h.id);
            const anos = anosDaHabilidade(h);
            return <li key={h.id}>
              <button type="button" aria-pressed={marcada} disabled={!marcada && cheio} onClick={() => alternar(h)}>
                <strong>{h.codigo}</strong>
                <span>{h.descricao}</span>
                <small>{[h.eixo, anos].filter(Boolean).join(' · ')}</small>
              </button>
            </li>;
          })}
        </ul>)}
  </fieldset>;
}
