import { GhostLoading } from '@/components/shared/GhostLoading';
import type { ModuloDetalhes } from '@/services/conteudo';
import { LearningShell } from './LearningShell';
import { LessonNavigator } from './LessonNavigator';
import { LessonStepper, type LessonStepItem } from './LessonStepper';

const noop = () => {};

const GHOST_STEPS: LessonStepItem[] = ['Etapa 1', 'Etapa 2', 'Etapa 3', 'Etapa 4'].map((label, index) => ({
  key: `ghost-${index}`,
  label,
  status: index === 0 ? 'current' : 'next',
}));

interface LessonLoadingProps {
  aulaId: number;
  /** Já em cache quando se chega pelo módulo: o fantasma usa o título, o tipo e a lista de aulas reais. */
  modulo: ModuloDetalhes | null;
}

/**
 * Carregamento da aula: a própria casca (voltar, título, etapas, painel, lista de aulas e rodapé)
 * em silhueta, no lugar e no tamanho da aula carregada. Vale para texto, quadrinho e vídeo.
 */
export function LessonLoading({ aulaId, modulo }: LessonLoadingProps) {
  const known = modulo?.aulas.find((aula) => aula.id === aulaId);
  return (
    <GhostLoading label="Carregando a aula">
      <LearningShell
        aulaId={aulaId}
        title={known?.title ?? 'Aula da trilha'}
        type={known?.type ?? 'texto'}
        xp={known?.xp ?? 20}
        duration={known?.duration ?? 5}
        sizeLabel="4 etapas"
        modulo={modulo}
        onBack={noop}
        progress={0}
        progressLabel="Etapa 1 de 4"
        steps={<LessonStepper steps={GHOST_STEPS} />}
        aside={<LessonNavigator modulo={modulo} activeAulaId={aulaId} onSelectAula={noop} />}
        footer={<span />}
      >
        <section className="lesson-pane">
          <div className="lesson-page">
            <h2>Etapa da aula</h2>
            <p>Texto da aula em carregamento, ocupando o espaço do conteúdo.</p>
            <p>Texto da aula em carregamento.</p>
          </div>
        </section>
      </LearningShell>
    </GhostLoading>
  );
}
