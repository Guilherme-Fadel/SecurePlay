import { useCallback, useEffect, useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { listarPlanosTurma } from '@/services/planosAula';
import { PlanoAulaTurmaDialog } from './PlanoAulaTurmaDialog';

/**
 * "Plano de aula" na jornada da turma: quais módulos têm plano (da turma ou da SecurePlay), o botão no
 * cabeçalho do módulo e o diálogo de leitura, impressão e adaptação. Quem edita o pedagógico (professor
 * vinculado, coordenação, direção) vê o botão em todo módulo, para criar um plano; o backend confere o escopo.
 */
export function usePlanoDaJornada(turmaId: number) {
  const [comPlano, setComPlano] = useState<Set<number>>(() => new Set());
  const [podeEditar, setPodeEditar] = useState(false);
  const [aberto, setAberto] = useState<{ id: number; titulo: string } | null>(null);
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    let ativo = true;
    listarPlanosTurma(turmaId).then(
      (lista) => {
        if (!ativo) return;
        setPodeEditar(lista.pode_editar);
        setComPlano(new Set(lista.modulos.filter((m) => m.numero !== null || m.adaptado_em !== null).map((m) => m.modulo_id)));
      },
      () => { if (ativo) { setComPlano(new Set()); setPodeEditar(false); } },
    );
    return () => { ativo = false; };
  }, [turmaId, versao]);
  const recarregar = useCallback(() => setVersao((v) => v + 1), []);
  const visivel = (moduloId: number) => comPlano.has(moduloId) || podeEditar;
  return {
    tem: visivel,
    botao: (modulo: { modulo_id: number; titulo: string }) => visivel(modulo.modulo_id) && <AppButton variant="ghost" size="sm"
      aria-label={`${comPlano.has(modulo.modulo_id) ? 'Plano de aula' : 'Criar plano de aula'} de ${modulo.titulo}`}
      onClick={() => setAberto({ id: modulo.modulo_id, titulo: modulo.titulo })}>{comPlano.has(modulo.modulo_id) ? 'Plano de aula' : 'Criar plano de aula'}</AppButton>,
    dialogo: <PlanoAulaTurmaDialog turmaId={turmaId} modulo={aberto} podeEditar={podeEditar} onMudou={recarregar} onClose={() => setAberto(null)} />,
  };
}
