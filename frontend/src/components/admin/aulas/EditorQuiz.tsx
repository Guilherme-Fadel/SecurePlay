import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { FieldError } from '@/components/admin/collectibles/FormSection';
import type { AulaDocumento, PerguntaQuiz } from '@/lib/aulaDocumento/contrato';
import type { ErroDocumento } from '@/services/adminAulas';
import { idsDoDocumento, LIMITES, mover, novaPergunta, remover, removerAlternativa, trocar } from './documentoEditor';

interface EditorQuizProps {
  documento: AulaDocumento;
  erros: ErroDocumento[];
  onChange: (doc: AulaDocumento) => void;
}

function Pergunta({ pergunta, indice, total, erros, onChange, onMover, onRemover }: {
  pergunta: PerguntaQuiz; indice: number; total: number; erros: ErroDocumento[];
  onChange: (p: PerguntaQuiz) => void; onMover: (para: number) => void; onRemover: () => void;
}) {
  const erro = (campo: string) => erros.find((e) => e.caminho === `quiz[${indice}].${campo}`)?.mensagem;
  const nomeGrupo = `correta-${pergunta.id}`;
  return <li className="aula-bloco">
    <header>
      <strong>Pergunta {indice + 1}</strong>
      <div className="aula-ordem">
        <AppButton variant="ghost" size="sm" aria-label={`Subir pergunta ${indice + 1}`} disabled={indice === 0} onClick={() => onMover(indice - 1)}>↑</AppButton>
        <AppButton variant="ghost" size="sm" aria-label={`Descer pergunta ${indice + 1}`} disabled={indice === total - 1} onClick={() => onMover(indice + 1)}>↓</AppButton>
        <AppButton variant="ghost" size="sm" aria-label={`Remover pergunta ${indice + 1}`} onClick={onRemover}>Remover</AppButton>
      </div>
    </header>
    <div className="admin-form-grid collectible-form-grid">
      <label className="admin-console-setting-field is-wide"><span>Pergunta</span>
        <textarea className="app-text-input collectible-textarea" rows={2} maxLength={LIMITES.pergunta} value={pergunta.pergunta} aria-invalid={erro('pergunta') ? true : undefined}
          onChange={(e) => onChange({ ...pergunta, pergunta: e.target.value })} />
        <FieldError>{erro('pergunta')}</FieldError>
      </label>
      <fieldset className="aula-alternativas is-wide">
        <legend>Alternativas <small>(marque a certa)</small></legend>
        {pergunta.alternativas.map((alt, j) => <div key={j} className="aula-alternativa">
          <input type="radio" name={nomeGrupo} checked={pergunta.correta === j} aria-label={`Alternativa ${j + 1} é a certa`} onChange={() => onChange({ ...pergunta, correta: j })} />
          <AppInput value={alt} maxLength={LIMITES.alternativa} aria-label={`Alternativa ${j + 1}`} aria-invalid={erro(`alternativas[${j}]`) ? true : undefined}
            onChange={(e) => onChange({ ...pergunta, alternativas: trocar(pergunta.alternativas, j, e.target.value) })} />
          <AppButton variant="ghost" size="sm" aria-label={`Remover alternativa ${j + 1}`} disabled={pergunta.alternativas.length <= LIMITES.alternativasMin}
            onClick={() => onChange(removerAlternativa(pergunta, j))}>Remover</AppButton>
        </div>)}
        <FieldError>{erro('alternativas') ?? pergunta.alternativas.map((_, j) => erro(`alternativas[${j}]`)).find(Boolean)}</FieldError>
        <AppButton variant="ghost" size="sm" disabled={pergunta.alternativas.length >= LIMITES.alternativasMax}
          onClick={() => onChange({ ...pergunta, alternativas: [...pergunta.alternativas, ''] })}>Adicionar alternativa</AppButton>
      </fieldset>
      <label className="admin-console-setting-field is-wide"><span>Explicação (mostrada depois da resposta)</span>
        <textarea className="app-text-input collectible-textarea" rows={2} maxLength={LIMITES.explicacao} value={pergunta.explicacao}
          onChange={(e) => onChange({ ...pergunta, explicacao: e.target.value })} />
        {erro('explicacao') ? <FieldError>{erro('explicacao')}</FieldError> : <small>{pergunta.explicacao.length}/{LIMITES.explicacao}</small>}
      </label>
    </div>
  </li>;
}

/** Perguntas do quiz. A resposta certa e a explicação só chegam ao aluno depois que ele responde. */
export function EditorQuiz({ documento, erros, onChange }: EditorQuizProps) {
  const quiz = documento.quiz;
  const setQuiz = (proximo: PerguntaQuiz[]) => onChange({ ...documento, quiz: proximo });
  return <section className="admin-console-settings-card aula-quiz-editor" aria-label="Quiz da aula">
    {quiz.length === 0 && <p className="aula-vazio">Sem quiz: a aula termina na última etapa. Adicione perguntas para fechar a aula com um quiz.</p>}
    <ol className="aula-blocos">
      {quiz.map((pergunta, i) => <Pergunta key={pergunta.id} pergunta={pergunta} indice={i} total={quiz.length} erros={erros}
        onChange={(p) => setQuiz(trocar(quiz, i, p))} onMover={(para) => setQuiz(mover(quiz, i, para))} onRemover={() => setQuiz(remover(quiz, i))} />)}
    </ol>
    <div className="aula-adicionar">
      <AppButton variant="secondary" size="control" disabled={quiz.length >= LIMITES.quizPerguntas}
        onClick={() => setQuiz([...quiz, novaPergunta(idsDoDocumento(documento))])}>Adicionar pergunta</AppButton>
      <small>{quiz.length}/{LIMITES.quizPerguntas} perguntas</small>
    </div>
  </section>;
}
