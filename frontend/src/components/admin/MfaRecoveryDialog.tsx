import { useId, useState, type FormEvent } from 'react';
import axios from 'axios';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { Modal } from '@/components/ui/modal';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { recuperarMfaUsuario } from '@/services/convites';

interface MfaRecoveryDialogProps {
  empresaId: number;
  usuario: { id: number; name: string; email: string | null; mfa_recuperacao_pendente?: boolean };
  onDone: (message: string) => void;
  onClose: () => void;
}

const CODE_INVALID = 'Código inválido. Confira o app autenticador e tente de novo.';

/** Texto da falha: o código errado tem mensagem própria; o resto usa a do servidor. */
export function mfaRecoveryErrorMessage(error: unknown): string {
  if (!axios.isAxiosError(error)) return 'Não foi possível recuperar o MFA agora.';
  const data = (error.response?.data ?? {}) as { code?: unknown; message?: unknown };
  if (data.code === 'mfa_code_invalid') return CODE_INVALID;
  if (!error.response) return 'Não conseguimos falar com o servidor. Verifique sua conexão.';
  if (error.response.status === 400 && Array.isArray(data.message)) return CODE_INVALID;
  return typeof data.message === 'string' && data.message.trim() ? data.message : 'Não foi possível recuperar o MFA agora.';
}

/**
 * Confirmação da recuperação de MFA: o platform_admin digita o código atual do próprio
 * app autenticador. Sem código válido o servidor não muda nada.
 */
export function MfaRecoveryDialog({ empresaId, usuario, onDone, onClose }: MfaRecoveryDialogProps) {
  const fieldId = useId();
  const [code, setCode] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = /^\d{6}$/.test(code);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || sending) return;
    setSending(true);
    setError(null);
    try {
      const result = await recuperarMfaUsuario(empresaId, usuario.id, code);
      onDone(result.message);
    } catch (failure) {
      setError(mfaRecoveryErrorMessage(failure));
      setCode('');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal open onClose={sending ? () => undefined : onClose} title="Recuperar MFA" maxWidth="480px">
      <form className="admin-mfa-recovery-form" onSubmit={(event) => void submit(event)}>
        <p>
          A verificação em duas etapas de <strong>{usuario.name}</strong> será redefinida agora: o app autenticador e os
          códigos de recuperação atuais deixam de valer e as sessões abertas são encerradas.
        </p>
        <p>
          {usuario.email ? <>Um link de uso único, válido por 60 minutos, vai para <strong>{usuario.email}</strong>. </> : null}
          Até o cadastro pelo link, a conta não entra só com a senha.
        </p>
        {usuario.mfa_recuperacao_pendente && <AdminFeedback variant="info">Já existe uma recuperação pendente. Confirmar envia um link novo e invalida o anterior.</AdminFeedback>}
        {error && <AdminFeedback variant="error">{error}</AdminFeedback>}
        <label className="admin-console-setting-field" htmlFor={fieldId}>
          <span>Seu código do app autenticador</span>
          <AppInput
            id={fieldId}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
            value={code}
            placeholder="000000"
            disabled={sending}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
          />
          <small>Confirme com o código de 6 números do <strong>seu</strong> app autenticador. Ação registrada na auditoria.</small>
        </label>
        <div className="admin-console-setting-actions">
          <AppButton variant="ghost" type="button" disabled={sending} onClick={onClose}>Cancelar</AppButton>
          <AppButton type="submit" disabled={!valid || sending}>{sending ? 'Confirmando…' : 'Recuperar MFA'}</AppButton>
        </div>
      </form>
    </Modal>
  );
}
