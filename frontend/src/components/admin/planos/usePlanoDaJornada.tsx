import { useEffect, useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { listarPlanosTurma } from '@/services/planosAula';
import { PlanoAulaTurmaDialog } from './PlanoAulaTurmaDialog';

/**
 * "Plano de aula" na jornada da turma: quais módulos têm plano publicado, o botão no cabeçalho do módulo e o
 * diálogo de leitura e impressão. Professor, coordenação, direção, plataforma e suporte (o backend confere o escopo).
 */
export function usePlanoDaJornada(turmaId: number) {
  const [comPlano, setComPlano] = useState<Set<number>>(() => new Set());
  const [aberto, setAberto] = useState<{ id: number; titulo: string } | null>(null);
  useEffect(() => {
    let ativo = true;
    listarPlanosTurma(turmaId).then(
      (lista) => { if (ativo) setComPlano(new Set(lista.map((p) => p.modulo_id))); },
      () => { if (ativo) setComPlano(new Set()); },
    );
    return () => { ativo = false; };
  }, [turmaId]);
  return {
    tem: (moduloId: number) => comPlano.has(moduloId),
    botao: (modulo: { modulo_id: number; titulo: string }) => comPlano.has(modulo.modulo_id) && <AppButton variant="ghost" size="sm" aria-label={`Plano de aula de ${modulo.titulo}`} onClick={() => setAberto({ id: modulo.modulo_id, titulo: modulo.titulo })}>Plano de aula</AppButton>,
    dialogo: <PlanoAulaTurmaDialog turmaId={turmaId} modulo={aberto} onClose={() => setAberto(null)} />,
  };
}
