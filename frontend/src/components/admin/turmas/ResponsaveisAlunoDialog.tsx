import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { Modal } from '@/components/ui/modal';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import {
  adicionarResponsavel,
  editarResponsavel,
  gerarRelatorioDoAluno,
  listarResponsaveis,
  obterResponsavel,
  reenviarConfirmacao,
  removerResponsavel,
  type ResponsaveisDoAluno,
  type ResponsavelNaLista,
  type ResultadoResponsavel,
} from '@/services/responsaveis';
import type { AlunoDaTurma } from '@/services/turmas';
import { mensagemDeErro } from './turmaUi';
import { AdminAcoesMenu } from '@/components/admin/AdminAcoesMenu';

function dataCurta(iso: string | null) {
  return iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—';
}

/** Rótulo e cor da situação, no mesmo selo da lista de usuários. */
function situacao(item: ResponsavelNaLista): { rotulo: string; classe: string; detalhe?: string } {
  if (item.status === 'confirmado') return { rotulo: 'Confirmado', classe: 'is-active', detalhe: `desde ${dataCurta(item.confirmado_em)}` };
  if (item.status === 'descadastrado') return { rotulo: 'Descadastrado', classe: 'is-inactive', detalhe: `em ${dataCurta(item.descadastrado_em)}` };
  if (item.na_fila) return { rotulo: 'Na fila de envio', classe: '', detalhe: 'sai assim que houver cota de e-mails' };
  if (item.confirmacao_vencida) return { rotulo: 'Link vencido', classe: 'is-inactive', detalhe: 'reenvie a confirmação' };
  return { rotulo: 'Aguardando confirmação', classe: '', detalhe: `enviado em ${dataCurta(item.confirmacao_enviada_em)}` };
}

function resumoDoEnvio({ envio }: ResultadoResponsavel, acao: string): string {
  if (envio === 'sem_mudanca') return 'Nada mudou: o e-mail é o mesmo.';
  if (envio === 'na_fila') return `${acao} O limite diário de e-mails foi atingido: a confirmação sai na próxima rodada, até amanhã.`;
  return `${acao} O responsável recebeu o e-mail de confirmação.`;
}

type Edicao = { id: number | null; email: string };

/**
 * Responsáveis do aluno na gestão da turma: até 2 e-mails, que só recebem o resumo
 * semanal depois de confirmar pelo link. A lista mostra o e-mail mascarado; o
 * completo só aparece ao editar. O aluno nunca vê estes dados.
 */
export function ResponsaveisAlunoDialog({ turmaId, aluno, onClose }: { turmaId: number; aluno: AlunoDaTurma; onClose: () => void }) {
  const ids = useId();
  const [dados, setDados] = useState<ResponsaveisDoAluno | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [edicao, setEdicao] = useState<Edicao>({ id: null, email: '' });
  const [remover, setRemover] = useState<ResponsavelNaLista | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [linkRelatorio, setLinkRelatorio] = useState<string | null>(null);
  const emAndamento = useRef(false);

  useEffect(() => {
    let ativo = true;
    setDados(null);
    listarResponsaveis(turmaId, aluno.id).then(
      (lista) => { if (ativo) setDados(lista); },
      (error: unknown) => { if (ativo) { setDados({ maximo: 2, itens: [] }); setErro(mensagemDeErro(error, 'Não foi possível carregar os responsáveis.')); } },
    );
    return () => { ativo = false; };
  }, [turmaId, aluno.id, tentativa]);

  const executar = async (acao: () => Promise<string | undefined>) => {
    if (emAndamento.current) return;
    emAndamento.current = true;
    setOcupado(true);
    setErro(null);
    setAviso(null);
    try {
      const mensagem = await acao();
      if (mensagem) setAviso(mensagem);
      setTentativa((n) => n + 1);
    } catch (error) {
      setErro(mensagemDeErro(error, 'Não foi possível concluir a ação.'));
    } finally {
      emAndamento.current = false;
      setOcupado(false);
    }
  };

  const salvar = (event: FormEvent) => {
    event.preventDefault();
    const email = edicao.email.trim();
    if (!email) { setErro('Informe o e-mail do responsável.'); return; }
    void executar(async () => {
      const resultado = edicao.id === null
        ? await adicionarResponsavel(turmaId, aluno.id, email)
        : await editarResponsavel(turmaId, aluno.id, edicao.id, email);
      setEdicao({ id: null, email: '' });
      return resumoDoEnvio(resultado, edicao.id === null ? 'Responsável cadastrado.' : 'E-mail alterado.');
    });
  };

  const editar = (item: ResponsavelNaLista) => void executar(async () => {
    const completo = await obterResponsavel(turmaId, aluno.id, item.id);
    setEdicao({ id: item.id, email: completo.email });
    return undefined;
  });

  const reenviar = (item: ResponsavelNaLista) => void executar(async () => resumoDoEnvio(await reenviarConfirmacao(turmaId, aluno.id, item.id), 'Confirmação reenviada.'));

  const confirmarRemocao = () => {
    const alvo = remover;
    setRemover(null);
    if (!alvo) return;
    void executar(async () => {
      await removerResponsavel(turmaId, aluno.id, alvo.id);
      if (edicao.id === alvo.id) setEdicao({ id: null, email: '' });
      return 'Responsável removido. Ele não recebe mais nenhum e-mail.';
    });
  };

  const verRelatorio = () => {
    // Abre a aba no clique (sem bloqueio de pop-up) e só depois põe o endereço.
    const janela = window.open('', '_blank');
    if (janela) janela.opener = null;
    void executar(async () => {
      try {
        const { caminho } = await gerarRelatorioDoAluno(turmaId, aluno.id);
        if (janela) janela.location.href = caminho;
        else setLinkRelatorio(caminho);
        return undefined;
      } catch (error) {
        janela?.close();
        throw error;
      }
    });
  };

  const itens = dados?.itens ?? [];
  const podeCadastrar = dados !== null && (edicao.id !== null || itens.length < dados.maximo);

  return <>
    <Modal open={remover === null} onClose={onClose} title={`Responsáveis de ${aluno.name}`} maxWidth="720px">
      <div className="responsaveis-dialog">
      <p>A escola cadastra até 2 e-mails por aluno. Cada responsável confirma pelo link do e-mail antes de receber o resumo semanal, toda segunda-feira. O aluno não vê estes e-mails.</p>
      {aviso && <AdminFeedback>{aviso}</AdminFeedback>}
      {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
      {linkRelatorio && <AdminFeedback>O navegador bloqueou a nova aba. <a href={linkRelatorio} target="_blank" rel="noreferrer">Abrir o relatório</a> (o link vale por 1 hora).</AdminFeedback>}
      {dados === null ? <LoadingIndicator label="Carregando responsáveis" />
        : !itens.length ? <p>Nenhum responsável cadastrado ainda.</p>
        : <div className="admin-list-table-wrap">
          <table className="admin-list-table">
            <caption className="sr-only">Responsáveis do aluno</caption>
            <thead><tr><th>E-mail</th><th>Situação</th><th>Último resumo</th><th>Ações</th></tr></thead>
            <tbody>{itens.map((item) => {
              const atual = situacao(item);
              return <tr key={item.id}>
                <td data-label="E-mail">{item.email_mascarado}</td>
                <td data-label="Situação">
                  <span className={`admin-user-status ${atual.classe}`.trim()}>{atual.rotulo}</span>
                  {atual.detalhe && <small className="responsaveis-detalhe">{atual.detalhe}</small>}
                </td>
                <td data-label="Último resumo">{dataCurta(item.ultimo_resumo_em)}</td>
                <td data-label="Ações" className="admin-acoes-celula"><AdminAcoesMenu rotulo={item.email_mascarado} acoes={[
                  { chave: 'editar', rotulo: 'Alterar e-mail', disabled: ocupado, onSelect: () => editar(item) },
                  item.status === 'pendente' && { chave: 'reenviar', rotulo: 'Reenviar confirmação', disabled: ocupado, onSelect: () => reenviar(item) },
                  { chave: 'remover', rotulo: 'Remover', perigo: true, disabled: ocupado, onSelect: () => setRemover(item) },
                ]} /></td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
      {podeCadastrar && <form className="responsaveis-form" noValidate onSubmit={salvar}>
        <label className="responsaveis-form-rotulo" htmlFor={`${ids}-email`}>{edicao.id === null ? 'Novo responsável' : 'Alterar e-mail'}</label>
        <div className="responsaveis-form-linha">
          <AppInput id={`${ids}-email`} type="email" autoComplete="off" maxLength={254} value={edicao.email} disabled={ocupado} onChange={(event) => setEdicao((atual) => ({ ...atual, email: event.target.value }))} placeholder="email@exemplo.com" aria-describedby={`${ids}-email-ajuda`} />
          <div className="admin-console-setting-actions">
            {edicao.id !== null && <AppButton variant="ghost" type="button" disabled={ocupado} onClick={() => setEdicao({ id: null, email: '' })}>Cancelar edição</AppButton>}
            <AppButton type="submit" variant={edicao.id === null ? 'secondary' : undefined} disabled={ocupado}>{edicao.id === null ? 'Cadastrar e enviar confirmação' : 'Salvar e enviar confirmação'}</AppButton>
          </div>
        </div>
        <small id={`${ids}-email-ajuda`}>{edicao.id === null ? 'O responsável recebe um e-mail explicando o que é a SecurePlay e o que será enviado.' : 'Outro e-mail precisa confirmar de novo antes de receber resumos.'}</small>
      </form>}
      <div className="admin-console-setting-actions responsaveis-rodape">
        <AppButton variant="secondary" disabled={ocupado} onClick={verRelatorio}>Ver relatório</AppButton>
        <AppButton variant="ghost" onClick={onClose}>Fechar</AppButton>
      </div>
      </div>
    </Modal>
    <Modal open={remover !== null} onClose={() => setRemover(null)} title="Remover responsável?" maxWidth="440px">
      <p>{remover?.email_mascarado} deixa de receber os resumos e os links de relatório já enviados param de funcionar.</p>
      <div className="admin-console-setting-actions">
        <AppButton variant="ghost" onClick={() => setRemover(null)}>Cancelar</AppButton>
        <AppButton onClick={confirmarRemocao}>Remover</AppButton>
      </div>
    </Modal>
  </>;
}
