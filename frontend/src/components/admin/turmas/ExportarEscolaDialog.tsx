import { useId, useRef, useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { Modal } from '@/components/ui/modal';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { exportarParaEscola } from '@/services/turmas';
import type { FormatoExportacao } from '@/services/exportacao';
import { EscolhaDeFormato } from '../EscolhaDeFormato';
import {
  FORMATOS_ESCOLARES,
  PERIODOS_EXPORTACAO,
  formInicial,
  hojeEmBrasilia,
  validarExportacao,
  type FormExportacao,
} from './exportacaoTurma';
import { mensagemDeErro } from './turmaUi';
import './turma-painel.css';

interface ExportarEscolaDialogProps {
  turmaId: number;
  turmaNome?: string;
  onClose: () => void;
}

/** R9: planilha de notas (Classroom, Moodle) ou de frequência para o sistema da escola. Fica na auditoria. */
export function ExportarEscolaDialog({ turmaId, turmaNome, onClose }: ExportarEscolaDialogProps) {
  const ids = useId();
  const [form, setForm] = useState<FormExportacao>(() => formInicial());
  const [tocado, setTocado] = useState(false);
  /** Só a frequência sai em PDF: Classroom e Moodle são arquivos para importar nesses sistemas. */
  const [arquivo, setArquivo] = useState<FormatoExportacao>('csv');
  const [baixando, setBaixando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const emAndamento = useRef(false);
  const validacao = validarExportacao(form);
  const formato = FORMATOS_ESCOLARES.find((item) => item.valor === form.formato) ?? FORMATOS_ESCOLARES[0];
  const notas = form.formato !== 'frequencia';
  const pdf = !notas && arquivo === 'pdf';
  const erroPeriodo = tocado ? validacao.erro : undefined;
  const mudar = <K extends keyof FormExportacao>(campo: K, valor: FormExportacao[K]) => setForm((atual) => ({ ...atual, [campo]: valor }));

  const baixar = async () => {
    setTocado(true);
    if (!validacao.params || emAndamento.current) return;
    emAndamento.current = true;
    setBaixando(true);
    setErro(null);
    try {
      await exportarParaEscola(turmaId, form.formato, pdf ? { ...validacao.params, formato: 'pdf' } : validacao.params);
      onClose();
    } catch (error) {
      setErro(mensagemDeErro(error, pdf ? 'Não foi possível gerar o PDF.' : 'Não foi possível gerar a planilha.'));
    } finally {
      emAndamento.current = false;
      setBaixando(false);
    }
  };

  return (
    <Modal open onClose={baixando ? () => undefined : onClose} title="Exportar para o sistema da escola" maxWidth="540px">
      <form className="turma-schedule-form" noValidate onSubmit={(event) => { event.preventDefault(); void baixar(); }}>
        <p>Gera um arquivo {turmaNome ? `da turma ${turmaNome}` : 'da turma'} com os alunos ativos, para o sistema da escola ou para imprimir. Leva nomes, então cada exportação fica registrada na auditoria.</p>
        {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
        <label className="admin-console-setting-field turma-aviso-field">
          <span>Formato</span>
          <AppSelect value={form.formato} disabled={baixando} aria-describedby={`${ids}-formato`} onChange={(event) => mudar('formato', event.target.value as FormExportacao['formato'])}>
            {FORMATOS_ESCOLARES.map((item) => <option key={item.valor} value={item.valor}>{item.rotulo}</option>)}
          </AppSelect>
          <small id={`${ids}-formato`}>{formato.descricao}</small>
        </label>
        {form.formato === 'moodle' && <label className="admin-console-setting-field turma-aviso-field">
          <span>Separador</span>
          <AppSelect value={form.separador} disabled={baixando} onChange={(event) => mudar('separador', event.target.value as FormExportacao['separador'])}>
            <option value="virgula">Vírgula (padrão do Moodle)</option>
            <option value="ponto-e-virgula">Ponto e vírgula</option>
          </AppSelect>
        </label>}
        {form.formato === 'frequencia' && <EscolhaDeFormato valor={arquivo} onChange={setArquivo} disabled={baixando} />}
        {form.formato === 'frequencia' && <label className="admin-console-setting-field turma-aviso-field">
          <span>Colunas de dias ativos</span>
          <AppSelect value={form.agrupar} disabled={baixando} onChange={(event) => mudar('agrupar', event.target.value as FormExportacao['agrupar'])}>
            <option value="semana">Por semana (de segunda)</option>
            <option value="mes">Por mês</option>
          </AppSelect>
        </label>}
        <label className="admin-console-setting-field turma-aviso-field">
          <span>Período</span>
          <AppSelect value={form.periodo} disabled={baixando} onChange={(event) => mudar('periodo', event.target.value as FormExportacao['periodo'])}>
            {PERIODOS_EXPORTACAO.map((item) => <option key={item.valor} value={item.valor}>{item.rotulo}</option>)}
          </AppSelect>
        </label>
        {form.periodo === 'personalizado' && <div className="turma-exportar-datas">
          <label className="admin-console-setting-field turma-aviso-field" htmlFor={`${ids}-de`}>
            <span>De</span>
            <input id={`${ids}-de`} className="app-text-input turma-datetime" type="date" max={form.ate || hojeEmBrasilia()} value={form.de} disabled={baixando} aria-invalid={!!erroPeriodo} aria-describedby={`${ids}-periodo`} onChange={(event) => mudar('de', event.target.value)} />
          </label>
          <label className="admin-console-setting-field turma-aviso-field" htmlFor={`${ids}-ate`}>
            <span>Até</span>
            <input id={`${ids}-ate`} className="app-text-input turma-datetime" type="date" max={hojeEmBrasilia()} value={form.ate} disabled={baixando} aria-invalid={!!erroPeriodo} aria-describedby={`${ids}-periodo`} onChange={(event) => mudar('ate', event.target.value)} />
          </label>
          <small id={`${ids}-periodo`} className={erroPeriodo ? 'turma-aviso-erro' : 'turma-hint'}>{erroPeriodo ?? 'Datas no horário de Brasília, até hoje.'}</small>
        </div>}
        {notas && <ul className="importacao-regras" aria-label="Como as notas são calculadas">
          <li><strong>Aula da jornada:</strong> acerto do quiz feito no período, de 0 a 100.</li>
          <li><strong>Tarefa com prazo no período:</strong> 100 se feita no prazo, 70 com atraso e vazio se pendente.</li>
          <li>Célula vazia: sem nota (quiz não feito no período ou tarefa pendente).</li>
        </ul>}
        {!pdf && <AdminFeedback variant="info">A coluna de identificação traz o código de acesso do aluno (SP-…), ou o nome quando não há código. Antes de importar, troque pelo e-mail ou pela matrícula que o sistema da escola usa.</AdminFeedback>}
        <div className="admin-console-setting-actions">
          <AppButton variant="ghost" type="button" disabled={baixando} onClick={onClose}>Cancelar</AppButton>
          <AppButton type="submit" disabled={baixando}>{baixando ? 'Gerando…' : pdf ? 'Baixar PDF' : 'Baixar planilha'}</AppButton>
        </div>
      </form>
    </Modal>
  );
}
