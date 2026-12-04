import { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { AulaDetalhes, QuizAnswer, QuizResult } from '@/services/conteudo';
import { useAulaProgress } from '@/hooks/useAulaProgress';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { LessonCheckpoint } from './LessonCheckpoint';
import { LessonQuestion } from './LessonQuestion';

interface AulaQuizProps {
  aula: AulaDetalhes;
  /** Volta para a leitura (descarta as respostas ainda não enviadas). */
  onBack: () => void;
  /** "Seguir na trilha". */
  onComplete: () => void;
  /** "Rever a leitura" depois do resultado. */
  onReread: () => void;
  /** Resultado aceito pelo servidor (a aula fica concluída). */
  onResult?: (result: QuizResult) => void;
}

/** Explicação de cada pergunta, quando a aula tem (aulas do construtor). */
function QuizReview({ questions, result }: { questions: AulaDetalhes['quiz']; result: QuizResult }) {
  const itens = result.corrections
    .flatMap((correction) => {
      const question = questions.find((q) => q.id === correction.questionId);
      return question && correction.explicacao ? [{ correction, question }] : [];
    });
  if (!itens.length) return null;
  return (
    <section className="lesson-quiz-review" aria-label="Revisão das respostas">
      <h3>Revise as respostas</h3>
      <ol>
        {itens.map(({ correction, question }) => (
          <li key={correction.questionId} className={correction.correct ? 'is-correct' : 'is-wrong'}>
            <strong>{question.text}</strong>
            <span>{correction.correct ? 'Você acertou.' : `Resposta certa: ${question.options[correction.correctIndex] ?? ''}`}</span>
            <p>{correction.explicacao}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

const resultTitle = (score: number) => (score >= 80 ? 'Excelente domínio!' : score >= 50 ? 'Bom progresso!' : 'Continue praticando');

/** Quiz embutido como etapa final. Acerto e XP vêm de `submitQuiz`; o cliente só exibe. */
export function AulaQuiz({ aula, onBack, onComplete, onReread, onResult }: AulaQuizProps) {
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [answers, setAnswers] = useState<QuizAnswer[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [result, setResult] = useState<QuizResult | null>(null);
  const { enviarQuiz, loading, error } = useAulaProgress();
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  const questions = aula.quiz;
  const question = questions[currentQuestion];
  const isLastQuestion = currentQuestion >= questions.length - 1;

  // O foco da pergunta é de LessonQuestion; o título do resultado (botão que enviou some) recebe o foco aqui.
  useEffect(() => {
    if (result) headingRef.current?.focus({ preventScroll: true });
  }, [result]);

  const handleNext = async () => {
    if (selectedIndex === null || !question) return;
    const nextAnswers = [...answers, { questionId: question.id, selectedIndex }];
    setAnswers(nextAnswers);

    if (isLastQuestion) {
      const quizResult = await enviarQuiz(aula.id, nextAnswers);
      if (quizResult) {
        setResult(quizResult);
        onResult?.(quizResult);
      } else {
        setAnswers(answers);
      }
      return;
    }

    setCurrentQuestion((current) => current + 1);
    setSelectedIndex(null);
  };

  if (result) {
    return (
      <div className="lesson-page">
        <LessonCheckpoint
          headingRef={headingRef}
          title={resultTitle(result.score)}
          summary={`Você acertou ${result.correctCount} de ${result.totalQuestions} perguntas · ${result.score}% de desempenho.`}
          xp={result.xpEarned}
          actions={<>
            <AppButton variant="chunky" tone="blue" icon={<ArrowRight size={18} aria-hidden="true" />} onClick={onComplete}>Seguir na trilha</AppButton>
            <AppButton variant="chunky" tone="ghost" onClick={onReread}>Rever a leitura</AppButton>
          </>}
        />
        <QuizReview questions={questions} result={result} />
      </div>
    );
  }

  if (!question) {
    return (
      <>
        <div className="lesson-page"><p className="lesson-empty" role="status">Nenhuma pergunta disponível para esta avaliação.</p></div>
        <nav className="lesson-nav" aria-label="Navegação do quiz">
          <AppButton variant="chunky" tone="ghost" size="sm" onClick={onBack}>Voltar à leitura</AppButton>
        </nav>
      </>
    );
  }

  return (
    <>
      <div className="lesson-page lesson-quiz">
        <LessonQuestion
          question={question}
          index={currentQuestion}
          total={questions.length}
          label="Avaliação"
          selectedIndex={selectedIndex}
          onSelect={setSelectedIndex}
        />
        {error && <p className="lesson-error" role="alert">{error}</p>}
      </div>
      <nav className="lesson-nav" aria-label="Navegação do quiz">
        <AppButton variant="chunky" tone="ghost" size="sm" onClick={onBack}>Voltar à leitura</AppButton>
        <span aria-live="polite">{selectedIndex === null ? 'Escolha uma alternativa' : `Quiz · pergunta ${currentQuestion + 1} de ${questions.length}`}</span>
        <AppButton variant="chunky" tone="blue" onClick={() => void handleNext()} disabled={selectedIndex === null || loading}>
          {loading ? 'Enviando...' : isLastQuestion ? 'Enviar respostas' : 'Confirmar resposta'}
        </AppButton>
      </nav>
    </>
  );
}
