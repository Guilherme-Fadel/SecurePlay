import { useEffect, useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { Modal } from '@/components/ui/modal';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { imprimirTrecho, mensagemDeErro } from '@/components/admin/turmas/turmaUi';
import { obterPlanoTurma, type PlanoAulaTurma } from '@/services/planosAula';
import { PlanoAulaLeitura } from './PlanoAulaLeitura';
import './planos.css';

/** Plano de aula publicado de um módulo da jornada, para o professor ler e imprimir (só leitura). */
export function PlanoAulaTurmaDialog({ turmaId, modulo, onClose }: { turmaId: number; modulo: { id: number; titulo: string } | null; onClose: () => void }) {
  const [plano, setPlano] = useState<PlanoAulaTurma | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    if (!modulo) return;
    let ativo = true;
    setPlano(null);
    setErro(null);
    obterPlanoTurma(turmaId, modulo.id).then(
      (dados) => { if (ativo) setPlano(dados); },
      (e: unknown) => { if (ativo) setErro(mensagemDeErro(e, 'Não foi possível abrir o plano de aula.')); },
    );
    return () => { ativo = false; };
  }, [turmaId, modulo]);

  return <Modal open={modulo !== null} onClose={onClose} title={`Plano de aula · ${modulo?.titulo ?? ''}`} maxWidth="760px">
    <div className="plano-turma">
      {erro && <p role="alert">{erro}</p>}
      {!erro && !plano && <LoadingIndicator label="Carregando plano de aula" />}
      {plano && <>
        <div className="plano-turma-acoes"><AppButton variant="ghost" size="sm" onClick={() => imprimirTrecho('imprimindo-plano')}>Imprimir ou salvar em PDF</AppButton></div>
        <p className="plano-turma-impressao">{plano.turma.nome} · impresso em {new Date().toLocaleDateString('pt-BR')}</p>
        <PlanoAulaLeitura plano={{ ...plano, titulo: plano.modulo.titulo, duracao: plano.duracao_minutos }} />
      </>}
    </div>
  </Modal>;
}
