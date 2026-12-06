import { useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { Modal } from '@/components/ui/modal';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import {
  IMPORTACAO_MAX_BYTES,
  baixarModeloImportacao,
  confirmarImportacaoAlunos,
  previaImportacaoAlunos,
  type AcessoImportado,
  type LinhaImportacao,
  type PreviaImportacao,
} from '@/services/turmas';
import { imprimirTrecho, mensagemDeErro } from './turmaUi';
import './turma-painel.css';

type Arquivo = { nome: string; texto: string };
type Resultado = { criados: number; ignoradas: number; responsaveis?: number; acessos: AcessoImportado[] };

const SITUACAO: Record<LinhaImportacao['situacao'], { rotulo: string; classe: string }> = {
  valida: { rotulo: 'Pronta', classe: 'is-active' },
  invalida: { rotulo: 'Com erro', classe: 'is-error' },
  duplicada: { rotulo: 'Duplicada', classe: 'is-inactive' },
};

function dataBr(iso: string | null) {
  return iso ? iso.split('-').reverse().join('/') : '—';
}

function plural(total: number, um: string, varios: string) {
  return `${total} ${total === 1 ? um : varios}`;
}

/** Primeiro passo: modelo, formato aceito e escolha do arquivo (lido como texto, sem upload direto). */
function EscolherArquivo({ turmaId, lendo, onArquivo, onErro }: { turmaId: number; lendo: boolean; onArquivo: (arquivo: Arquivo) => void; onErro: (mensagem: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const escolher = async (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    if (file.size > IMPORTACAO_MAX_BYTES) { onErro('O arquivo passa de 200 KB. Divida a planilha em partes menores.'); return; }
    try { onArquivo({ nome: file.name, texto: await file.text() }); } catch { onErro('Não foi possível ler o arquivo.'); }
  };
  const baixarModelo = () => { void baixarModeloImportacao(turmaId).catch((error: unknown) => onErro(mensagemDeErro(error, 'Não foi possível baixar o modelo.'))); };
  return <>
    <p>Cada linha da planilha vira uma conta de aluno já dentro desta turma. Os alunos não precisam de e-mail: cada um recebe um código de acesso e um QR code para criar a própria senha.</p>
    <ul className="importacao-regras">
      <li>Arquivo CSV em UTF-8, separado por ponto e vírgula ou vírgula, com até 300 alunos e 200 KB.</li>
      <li>Colunas: <strong>nome</strong> (obrigatória), <strong>apelido</strong>, <strong>data_nascimento</strong> (DD/MM/AAAA) e <strong>email_responsavel</strong>, todas opcionais.</li>
      <li>O responsável recebe um e-mail para confirmar antes de receber qualquer resumo semanal.</li>
      <li>Não inclua telefone, e-mail ou documentos dos alunos: o arquivo é recusado.</li>
    </ul>
    <div className="importacao-arquivo">
      <AppButton variant="ghost" size="control" onClick={baixarModelo}>Baixar modelo CSV</AppButton>
      <AppButton size="control" disabled={lendo} onClick={() => input.current?.click()}>{lendo ? 'Analisando…' : 'Escolher arquivo'}</AppButton>
      <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={(event) => void escolher(event.target.files?.[0])} />
    </div>
  </>;
}

function TabelaPrevia({ linhas }: { linhas: LinhaImportacao[] }) {
  const comResponsavel = linhas.some((linha) => linha.email_responsavel);
  return <div className="admin-list-table-wrap importacao-previa">
    <table className="admin-list-table">
      <caption className="sr-only">Prévia das linhas da planilha</caption>
      <thead><tr><th>Linha</th><th>Nome</th><th>Apelido</th><th>Nascimento</th>{comResponsavel && <th>Responsável</th>}<th>Situação</th></tr></thead>
      <tbody>{linhas.map((linha) => {
        const situacao = SITUACAO[linha.situacao];
        return <tr key={linha.linha}>
          <td data-label="Linha">{linha.linha}</td>
          <td data-label="Nome">{linha.nome || '—'}</td>
          <td data-label="Apelido">{linha.apelido ?? '—'}</td>
          <td data-label="Nascimento">{dataBr(linha.data_nascimento)}</td>
          {comResponsavel && <td data-label="Responsável">{linha.email_responsavel ?? '—'}</td>}
          <td data-label="Situação">
            <span className={`admin-user-status importacao-situacao ${situacao.classe}`}>{situacao.rotulo}</span>
            {linha.motivos.map((motivo) => <small key={motivo}>{motivo}</small>)}
            {linha.avisos?.map((aviso) => <small key={aviso} className="importacao-aviso">{aviso}</small>)}
          </td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

/** Segundo passo: resumo, tabela linha a linha e a confirmação. */
function PassoPrevia({ nomeArquivo, previa, ocupado, onRecomecar, onConfirmar }: { nomeArquivo?: string; previa: PreviaImportacao; ocupado: boolean; onRecomecar: () => void; onConfirmar: () => void }) {
  const problemas = [
    previa.invalidas ? `${previa.invalidas} com erro` : '',
    previa.duplicadas ? plural(previa.duplicadas, 'duplicada', 'duplicadas') : '',
  ].filter(Boolean);
  const rotulo = ocupado ? 'Criando contas…' : previa.validas ? `Criar ${plural(previa.validas, 'conta', 'contas')}` : 'Nada para criar';
  return <>
    <p className="importacao-resumo" role="status">
      <strong>{nomeArquivo}</strong>: {plural(previa.total, 'linha', 'linhas')}, {plural(previa.validas, 'pronta', 'prontas')} para criar{problemas.map((texto) => `, ${texto}`).join('')}.
      {previa.validas < previa.total && ' Linhas com erro ou duplicadas não serão criadas; corrija a planilha e escolha o arquivo de novo se quiser incluí-las.'}
      {previa.ja_na_escola > 0 && ` Atenção: ${plural(previa.ja_na_escola, 'nome já existe', 'nomes já existem')} na escola; confira se não são as mesmas crianças antes de criar.`}
    </p>
    <TabelaPrevia linhas={previa.linhas} />
    <div className="admin-console-setting-actions">
      <AppButton variant="ghost" disabled={ocupado} onClick={onRecomecar}>Escolher outro arquivo</AppButton>
      <AppButton disabled={ocupado || !previa.validas} onClick={onConfirmar}>{rotulo}</AppButton>
    </div>
  </>;
}

/** Folha de acessos: mesmo cartão recortável da folha de convites, com o nome e o código de cada aluno. */
function FolhaDeAcessos({ turmaNome, resultado }: { turmaNome: string; resultado: Resultado }) {
  return <>
    <div className="folha-acesso-acoes">
      <p>{plural(resultado.criados, 'conta criada', 'contas criadas')}{resultado.ignoradas ? ` e ${plural(resultado.ignoradas, 'linha ignorada', 'linhas ignoradas')}` : ''}.{resultado.responsaveis ? ` ${plural(resultado.responsaveis, 'responsável vai', 'responsáveis vão')} receber o e-mail de confirmação.` : ''} Imprima agora: os QR codes só aparecem nesta tela e valem por 14 dias. Depois disso, use “Redefinir acesso” na lista de alunos.</p>
      <AppButton onClick={() => imprimirTrecho('imprimindo-folha')}>Imprimir folha de acessos</AppButton>
    </div>
    <div className="folha-acesso" aria-label="Acessos para imprimir">
      {resultado.acessos.map((acesso) => <figure key={acesso.id} className="folha-acesso-cartao">
        <QRCodeSVG value={`${window.location.origin}/recuperar-acesso#${acesso.token}`} size={112} marginSize={1} />
        <figcaption>
          <strong>{acesso.nome}</strong>
          <span>{turmaNome}</span>
          <span className="folha-acesso-codigo">{acesso.login_code}</span>
          <small>Aponte a câmera para criar sua senha. Depois entre com este código.</small>
        </figcaption>
      </figure>)}
    </div>
  </>;
}

/** Importar planilha: prévia validada no servidor e confirmação única, que cria as contas na turma. */
export function ImportarAlunosDialog({ turmaId, turmaNome, empresaId, onClose, onImportados }: { turmaId: number; turmaNome?: string; empresaId?: number; onClose: () => void; onImportados: () => void }) {
  const [arquivo, setArquivo] = useState<Arquivo | null>(null);
  const [previa, setPrevia] = useState<PreviaImportacao | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Trava síncrona contra duplo clique; o servidor também recusa a segunda confirmação.
  const enviando = useRef(false);

  const analisar = async (escolhido: Arquivo) => {
    setArquivo(escolhido);
    setErro(null);
    setOcupado(true);
    try { setPrevia(await previaImportacaoAlunos(turmaId, escolhido.texto)); } catch (error) {
      setPrevia(null);
      setErro(mensagemDeErro(error, 'Não foi possível analisar a planilha.'));
    } finally { setOcupado(false); }
  };

  const confirmar = async () => {
    if (!arquivo || !previa || enviando.current) return;
    enviando.current = true;
    setOcupado(true);
    setErro(null);
    try {
      setResultado(await confirmarImportacaoAlunos(turmaId, arquivo.texto, previa.assinatura, empresaId));
      onImportados();
    } catch (error) {
      setErro(mensagemDeErro(error, 'Não foi possível criar as contas.'));
    } finally { enviando.current = false; setOcupado(false); }
  };

  const recomecar = () => { setArquivo(null); setPrevia(null); setErro(null); };
  const nomeTurma = previa?.turma.nome ?? turmaNome ?? 'Turma';

  if (resultado) return <Modal open onClose={onClose} title="Folha de acessos" maxWidth="900px">
    <FolhaDeAcessos turmaNome={nomeTurma} resultado={resultado} />
  </Modal>;

  return <Modal open onClose={onClose} title="Importar planilha de alunos" maxWidth={previa ? '900px' : '560px'}>
    {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
    {!previa ? <>
      <EscolherArquivo turmaId={turmaId} lendo={ocupado} onArquivo={(escolhido) => void analisar(escolhido)} onErro={setErro} />
      <div className="admin-console-setting-actions"><AppButton variant="ghost" onClick={onClose}>Cancelar</AppButton></div>
    </> : <PassoPrevia nomeArquivo={arquivo?.nome} previa={previa} ocupado={ocupado} onRecomecar={recomecar} onConfirmar={() => void confirmar()} />}
  </Modal>;
}
