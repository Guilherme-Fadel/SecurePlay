import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { Modal } from '@/components/ui/modal';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { UsuarioAtividadePanel } from '@/components/admin/usuarios/UsuarioAtividadePanel';
import { criarConvitesEmLote, redefinirAcessoAluno, type AlunoDaTurma } from '@/services/turmas';
import { imprimirTrecho, mensagemDeErro } from './turmaUi';
import './turma-painel.css';

/** Ficha de atividade do aluno para o professor. */
export function AtividadeAlunoDialog({ turmaId, aluno, onClose }: { turmaId: number; aluno: AlunoDaTurma; onClose: () => void }) {
  return <Modal open onClose={onClose} title={aluno.nickname ? `${aluno.name} (${aluno.nickname})` : aluno.name} maxWidth="760px">
    <UsuarioAtividadePanel usuarioId={aluno.id} role="user" turmaId={turmaId} />
  </Modal>;
}

/** Gera o link de redefinição de uso único para o professor entregar ao aluno. */
export function RedefinirAcessoDialog({ turmaId, aluno, onClose }: { turmaId: number; aluno: AlunoDaTurma; onClose: () => void }) {
  const [link, setLink] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);
  const gerar = async () => {
    setGerando(true);
    setErro(null);
    try {
      const resultado = await redefinirAcessoAluno(turmaId, aluno.id);
      setLink(`${window.location.origin}/recuperar-acesso#${resultado.reset_token}`);
    } catch (error) {
      setErro(mensagemDeErro(error, 'Não foi possível gerar o link. Só alunos que entram por usuário e senha têm redefinição pelo professor.'));
    } finally {
      setGerando(false);
    }
  };
  return <Modal open onClose={onClose} title={`Redefinir acesso de ${aluno.name}`} maxWidth="520px">
    <div className="turma-dialogo">
    {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
    {!link ? <>
      <p>Gera um link de uso único, válido por 20 minutos, para o aluno criar uma nova senha. Entregue diretamente ao aluno: quem tiver o link troca a senha.</p>
      <div className="admin-console-setting-actions">
        <AppButton variant="ghost" onClick={onClose}>Cancelar</AppButton>
        <AppButton disabled={gerando} onClick={() => gerar()}>{gerando ? 'Gerando…' : 'Gerar link'}</AppButton>
      </div>
    </> : <>
      <AppInput aria-label="Link temporário de redefinição" readOnly value={link} />
      <div className="admin-console-setting-actions">
        <AppButton variant="ghost" onClick={onClose}>Fechar</AppButton>
        <AppButton onClick={() => navigator.clipboard.writeText(link)}>Copiar link</AppButton>
      </div>
    </>}
    </div>
  </Modal>;
}

/** Folha de acesso: um convite de uso único com QR code por aluno, pronto para imprimir e recortar. */
export function FolhaAcessoDialog({ turmaId, turmaNome, onClose }: { turmaId: number; turmaNome?: string; onClose: () => void }) {
  const [quantidade, setQuantidade] = useState(30);
  const [convites, setConvites] = useState<Array<{ token: string; expira_em: string | null }> | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);
  const gerar = async () => {
    setGerando(true);
    setErro(null);
    try {
      setConvites((await criarConvitesEmLote(turmaId, quantidade)).convites);
    } catch (error) {
      setErro(mensagemDeErro(error, 'Não foi possível gerar os convites.'));
    } finally {
      setGerando(false);
    }
  };
  if (convites) return <Modal open onClose={onClose} title="Folha de acesso" maxWidth="900px">
    <div className="folha-acesso-acoes">
      <p>Cada código vale para um único aluno e perde a validade em 14 dias. Guarde a folha com cuidado: quem tem o código cria a conta na turma.</p>
      <AppButton onClick={() => imprimirTrecho('imprimindo-folha')}>Imprimir</AppButton>
    </div>
    <div className="folha-acesso" aria-label="Convites para imprimir">
      {convites.map((convite, indice) => <figure key={convite.token} className="folha-acesso-cartao">
        <QRCodeSVG value={`${window.location.origin}/cadastro#${convite.token}`} size={112} marginSize={1} />
        <figcaption><strong>{turmaNome ?? 'Turma'}</strong><span>Aluno {indice + 1}</span><small>Aponte a câmera para criar sua conta</small></figcaption>
      </figure>)}
    </div>
  </Modal>;
  return <Modal open onClose={onClose} title="Folha de acesso da turma" maxWidth="480px">
    <div className="turma-dialogo">
      {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
      <p>Gera um convite de uso único com QR code para cada aluno. Quem abrir o convite cria a própria conta já dentro desta turma.</p>
      <label className="admin-console-setting-field"><span>Quantidade de convites (1 a 60)</span>
        <input className="app-text-input" type="number" inputMode="numeric" min={1} max={60} value={quantidade} disabled={gerando} onChange={(event) => setQuantidade(Math.min(60, Math.max(1, Number(event.target.value) || 1)))} />
      </label>
      <div className="admin-console-setting-actions turma-dialogo-rodape">
        <AppButton variant="ghost" onClick={onClose}>Cancelar</AppButton>
        <AppButton disabled={gerando} onClick={() => gerar()}>{gerando ? 'Gerando…' : 'Gerar folha'}</AppButton>
      </div>
    </div>
  </Modal>;
}
