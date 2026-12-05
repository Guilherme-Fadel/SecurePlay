import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { Modal } from '@/components/ui/modal';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { listarCertificadosDoAluno, revogarCertificado, rotasCertificado, type Certificado } from '@/services/certificados';
import type { AlunoDaTurma } from '@/services/turmas';
import { mensagemDeErro } from './turmaUi';

function dataCurta(iso: string) {
  return new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

/** Certificados do aluno para a gestão: abrir para imprimir; a plataforma também revoga. */
export function CertificadosAlunoDialog({ aluno, onClose }: { aluno: AlunoDaTurma; onClose: () => void }) {
  const { user } = useCurrentUser();
  const podeRevogar = user?.role === 'platform_admin';
  const [itens, setItens] = useState<Certificado[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [revogar, setRevogar] = useState<Certificado | null>(null);
  const [revogando, setRevogando] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let ativo = true;
    setItens(null);
    setErro(null);
    listarCertificadosDoAluno(aluno.id).then(
      (lista) => { if (ativo) setItens(lista); },
      (error: unknown) => { if (ativo) { setItens([]); setErro(mensagemDeErro(error, 'Não foi possível carregar os certificados.')); } },
    );
    return () => { ativo = false; };
  }, [aluno.id, tentativa]);

  const confirmarRevogacao = async () => {
    const alvo = revogar;
    if (!alvo) return;
    setRevogando(true);
    try {
      const atualizado = await revogarCertificado(alvo.id);
      setItens((lista) => lista?.map((item) => (item.id === atualizado.id ? atualizado : item)) ?? null);
      setRevogar(null);
    } catch (error) {
      setErro(mensagemDeErro(error, 'Não foi possível revogar o certificado.'));
      setRevogar(null);
    } finally {
      setRevogando(false);
    }
  };

  return <>
    <Modal open={revogar === null} onClose={onClose} title={`Certificados de ${aluno.name}`} maxWidth="680px">
      {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
      {itens === null ? <LoadingIndicator label="Carregando certificados" />
        : erro && !itens.length ? <p><AppButton variant="ghost" size="sm" onClick={() => setTentativa((n) => n + 1)}>Tentar novamente</AppButton></p>
        : !itens.length ? <p>Nenhum certificado ainda. O certificado sai quando o aluno conclui todas as aulas de um módulo.</p>
        : <div className="admin-list-table-wrap">
          <table className="admin-list-table">
            <caption className="sr-only">Certificados do aluno</caption>
            <thead><tr><th>Módulo</th><th>Concluído em</th><th>Situação</th><th>Ações</th></tr></thead>
            <tbody>{itens.map((certificado) => <tr key={certificado.id}>
              <td data-label="Módulo">{certificado.modulo_titulo}</td>
              <td data-label="Concluído em">{dataCurta(certificado.concluido_em)}</td>
              <td data-label="Situação">
                <span className={`admin-user-status${certificado.revogado ? ' is-inactive' : ''}`}>{certificado.revogado ? 'Revogado' : 'Válido'}</span>
              </td>
              <td data-label="Ações"><div className="flex flex-wrap gap-1">
                <Link className="app-button app-button--ghost app-button--sm" to={rotasCertificado.gestao(certificado.id)} target="_blank" rel="noopener">
                  <span>Abrir para imprimir</span>
                </Link>
                {podeRevogar && !certificado.revogado && <AppButton variant="ghost" size="sm" onClick={() => setRevogar(certificado)}>Revogar</AppButton>}
              </div></td>
            </tr>)}</tbody>
          </table>
        </div>}
      <div className="admin-console-setting-actions">
        <AppButton variant="ghost" onClick={onClose}>Fechar</AppButton>
      </div>
    </Modal>
    <Modal open={revogar !== null} onClose={() => setRevogar(null)} title="Revogar certificado?" maxWidth="440px">
      <p>O certificado de {revogar?.modulo_titulo} passa a aparecer como revogado na verificação pública. Não dá para desfazer.</p>
      <div className="admin-console-setting-actions">
        <AppButton variant="ghost" onClick={() => setRevogar(null)}>Cancelar</AppButton>
        <AppButton disabled={revogando} onClick={() => void confirmarRevogacao()}>{revogando ? 'Revogando…' : 'Revogar'}</AppButton>
      </div>
    </Modal>
  </>;
}
