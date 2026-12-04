import { LessonLoading } from './LessonLoading';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { useAula } from '@/hooks/useAula';
import { useAulaProgress } from '@/hooks/useAulaProgress';
import { useModulo } from '@/hooks/useModulo';
import { usePageNavigation } from '@/hooks/usePageNavigation';
import { AulaQuiz } from './AulaQuiz';
import { LearningShell } from './LearningShell';
import { LessonCheckpoint } from './LessonCheckpoint';
import { LessonNavigator } from './LessonNavigator';
import { LessonState } from './LessonState';
import { LessonStepper } from './LessonStepper';
import { useLessonStepFocus } from './lessonFocus';
import { NEXT_LABEL, lessonNextAction, pagedStepItems, readerPercent } from './lessonStepItems';
import { ProgressSaveStatus } from './ProgressSaveStatus';
import { useCanonicalLearnPath } from './useCanonicalLearnPath';
import { useReadingGate } from './useReadingGate';
import { EtapaBlocos, videosObrigatorios } from './blocos/EtapaBlocos';

interface AulaBlocosProps {
  aulaId: number;
  moduloId: number;
  onBack: () => void;
  onSelectAula: (aulaId: number) => void;
}

/**
 * Player das aulas montadas no construtor (ADR 0004). Cada etapa do documento conta
 * como uma página para o progresso; vídeos obrigatórios seguram o avanço até 90%.
 */
export function AulaBlocos({ aulaId, moduloId, onBack, onSelectAula }: AulaBlocosProps) {
  const { aula, setAula, loading, error: aulaError, errorKind, refetch } = useAula(aulaId);
  const { modulo, refetch: refetchModulo } = useModulo(moduloId);
  useCanonicalLearnPath(modulo, aula && { id: aula.id, title: aula.title, moduloId: aula.modulo_id });
  const { concluir, salvarProgresso, retryProgress, saveStatus, loading: concluding, error: progressError } = useAulaProgress();
  const [showQuiz, setShowQuiz] = useState(false);
  const [xpGanho, setXpGanho] = useState<number | null>(null);
  const [furthest, setFurthest] = useState(0);
  const [assistidos, setAssistidos] = useState<ReadonlySet<string>>(new Set());
  const restored = useRef(false);
  const etapas = aula?.documento?.etapas ?? [];
  const hasQuiz = (aula?.quiz?.length ?? 0) > 0;
  const { readingNotice, confirmRead } = useReadingGate({ lessonId: aula?.id, pageCount: etapas.length, save: salvarProgresso });
  const openQuiz = useCallback(() => { void confirmRead().then((accepted) => { if (accepted) setShowQuiz(true); }); }, [confirmRead]);
  const { currentPage, isLastPage, goNext, goPrev, goTo } = usePageNavigation({
    totalPages: etapas.length,
    enabled: !showQuiz,
    onLastPage: hasQuiz && !aula?.completed ? openQuiz : undefined,
  });
  const { headingRef, arm } = useLessonStepFocus(showQuiz ? 'quiz' : currentPage);
  const marcarAssistido = useCallback((id: string) => {
    setAssistidos((atual) => (atual.has(id) ? atual : new Set(atual).add(id)));
  }, []);

  useEffect(() => {
    if (!aula || restored.current) return;
    restored.current = true;
    const target = Math.min(aula.progress.lastPage, Math.max(0, etapas.length - 1));
    arm(target === currentPage ? null : target);
    goTo(target);
    setFurthest(target);
  }, [aula?.id, etapas.length, goTo]);

  useEffect(() => {
    setFurthest((value) => Math.max(value, currentPage));
  }, [currentPage]);

  useEffect(() => {
    if (!aula || !restored.current || showQuiz || aula.completed || !etapas.length) return;
    const timer = window.setTimeout(() => {
      const percent = Math.min(99, Math.round(((currentPage + 1) / etapas.length) * 100));
      void salvarProgresso(aula.id, { progress_percent: percent, last_page: currentPage });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [aula?.id, aula?.completed, currentPage, etapas.length, salvarProgresso, showQuiz]);

  const markCompleted = () => {
    setAula((previous) => previous ? { ...previous, completed: true, progress: { ...previous.progress, percent: 100 } } : previous);
    void refetchModulo();
  };

  const handleComplete = async () => {
    if (!(await confirmRead())) return;
    const result = await concluir(aulaId);
    if (!result) return;
    setXpGanho(result.xp_ganho);
    markCompleted();
  };

  if (loading || !aula) {
    if (!aulaError) return <LessonLoading aulaId={aulaId} modulo={modulo} />;
    return <LessonState message={aulaError} kind={errorKind} onRetry={refetch} onBack={onBack} />;
  }

  const etapa = etapas[currentPage];
  // Quem já passou desta etapa (ou concluiu a aula) não precisa assistir de novo.
  const faltaVideo = !aula.completed && currentPage >= furthest && videosObrigatorios(etapa).some((id) => !assistidos.has(id));
  const quizReachable = hasQuiz && !aula.completed && furthest >= etapas.length - 1;
  const goToStep = (index: number) => { setShowQuiz(false); goTo(index); };
  const steps = pagedStepItems({
    labels: etapas.map((item) => item.rotulo),
    currentPage, showQuiz, completed: aula.completed, hasQuiz, quizReachable, onPage: goToStep, onQuiz: openQuiz,
  });
  const action = lessonNextAction(isLastPage, hasQuiz, aula.completed);
  const nextLabel = concluding ? 'Registrando...' : NEXT_LABEL[action];
  const handleNext = action === 'leave' ? onBack : action === 'complete' ? () => void handleComplete() : goNext;
  const contagem = `${etapas.length} ${etapas.length === 1 ? 'etapa' : 'etapas'}`;

  return (
    <LearningShell
      aulaId={aulaId}
      title={aula.title}
      type={aula.type}
      xp={aula.xp}
      duration={aula.duration}
      sizeLabel={etapas.length ? `${contagem}${hasQuiz ? ' + quiz' : ''}` : null}
      modulo={modulo}
      onBack={onBack}
      progress={showQuiz ? 100 : readerPercent(aula.completed, currentPage, etapas.length)}
      progressLabel={showQuiz ? 'Etapas concluídas · quiz em andamento' : etapas.length ? `Etapa ${currentPage + 1} de ${etapas.length}` : 'Sem conteúdo publicado'}
      steps={<LessonStepper steps={steps} />}
      aside={<LessonNavigator modulo={modulo} activeAulaId={aulaId} onSelectAula={onSelectAula} />}
      footer={!showQuiz ? <>
        {progressError && <p className="lesson-error" role="alert">{progressError}</p>}
        <ProgressSaveStatus status={saveStatus} onRetry={retryProgress} />
      </> : undefined}
    >
      <section className="lesson-pane" aria-label={showQuiz ? 'Quiz da aula' : `Etapa ${currentPage + 1} de ${etapas.length}`}>
        {showQuiz ? (
          <AulaQuiz aula={aula} onBack={() => goToStep(etapas.length - 1)} onComplete={onBack} onReread={() => goToStep(0)} onResult={markCompleted} />
        ) : <>
          {etapa
            ? <EtapaBlocos key={`${aulaId}-${currentPage}`} etapa={etapa} headingRef={headingRef} onVideoAssistido={marcarAssistido} />
            : <div className="lesson-page"><p className="lesson-empty" role="status"><strong>Conteúdo indisponível.</strong> Esta aula ainda não tem etapas publicadas.</p></div>}

          {xpGanho !== null && (
            <LessonCheckpoint variant="compact" title="Aula concluída!" xp={xpGanho}
              actions={<AppButton variant="chunky" tone="blue" onClick={onBack}>Seguir na trilha</AppButton>} />
          )}

          {(etapas.length > 0 || hasQuiz) && (
            <nav className="lesson-nav" aria-label="Navegação da aula">
              {(readingNotice || faltaVideo) && <p className="lesson-hint" role="status">{faltaVideo ? 'Assista ao vídeo desta etapa para seguir.' : readingNotice}</p>}
              <AppButton variant="chunky" tone="ghost" size="sm" onClick={goPrev} disabled={currentPage === 0}>Voltar</AppButton>
              <span aria-live="polite">{etapas.length ? `Etapa ${currentPage + 1} de ${etapas.length}` : 'Sem etapas'}</span>
              {xpGanho === null && (
                <AppButton variant="chunky" tone="blue" onClick={handleNext} disabled={concluding || faltaVideo}>
                  {nextLabel}
                </AppButton>
              )}
            </nav>
          )}
        </>}
      </section>
    </LearningShell>
  );
}
