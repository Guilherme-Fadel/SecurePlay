import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { listarPlanosDaTurma, type PlanosDaTurma } from '@/services/planosAula';
import { PlanoNaTurmaDialog } from './PlanoNaTurmaDialog';
import { novoPlanoPath } from './planosRotas';

type Aberto = { planoId: number; rotulo: string };

/**
 * Planos na jornada da turma: "Plano do módulo" no cabeçalho de cada módulo e "Plano de aula" em cada aula que
 * tiver um plano vinculado; "Novo plano" leva à biblioteca já com o módulo e a turma escolhidos.
 */
export function usePlanosDaJornada(turmaId: number) {
  const [dados, setDados] = useState<PlanosDaTurma | null>(null);
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    let ativo = true;
    listarPlanosDaTurma(turmaId).then((r) => { if (ativo) setDados(r); }, () => { if (ativo) setDados(null); });
    return () => { ativo = false; };
  }, [turmaId, versao]);
  const recarregar = useCallback(() => setVersao((v) => v + 1), []);

  const porAlvo = useMemo(() => new Map((dados?.planos ?? []).map((p) => [`${p.tipo}:${p.alvo_id}`, p])), [dados]);
  const doModulo = (moduloId: number) => porAlvo.get(`modulo:${moduloId}`);
  const daAula = (aulaId: number) => porAlvo.get(`aula:${aulaId}`);
  const podeCriar = Boolean(dados?.pode_criar);

  return {
    temNoModulo: (moduloId: number) => Boolean(doModulo(moduloId)) || podeCriar,
    temNaAula: (aulaId: number) => Boolean(daAula(aulaId)),
    botoesDoModulo: (modulo: { modulo_id: number; titulo: string }) => {
      const plano = doModulo(modulo.modulo_id);
      return <>
        {plano && <AppButton variant="ghost" size="sm" aria-label={`Plano do módulo ${modulo.titulo}`} onClick={() => setAberto({ planoId: plano.plano_id, rotulo: `Plano do módulo · ${modulo.titulo}` })}>Plano do módulo</AppButton>}
        {podeCriar && <Link className="app-button app-button--ghost app-button--sm turma-plano-novo" aria-label={`Novo plano para ${modulo.titulo}`} to={novoPlanoPath({ tipo: plano ? 'aula' : 'modulo', modulo: modulo.modulo_id, turma: turmaId })}><span>Novo plano</span></Link>}
      </>;
    },
    botaoDaAula: (aula: { aula_id: number; titulo: string }) => {
      const plano = daAula(aula.aula_id);
      return plano && <AppButton variant="ghost" size="sm" aria-label={`Plano de aula de ${aula.titulo}`} onClick={() => setAberto({ planoId: plano.plano_id, rotulo: `Plano de aula · ${aula.titulo}` })}>Plano de aula</AppButton>;
    },
    dialogo: <PlanoNaTurmaDialog turmaId={turmaId} aberto={aberto} podeDesvincular={Boolean(dados?.pode_desvincular)} onMudou={recarregar} onClose={() => setAberto(null)} />,
  };
}
