import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LoginClassroom } from '@/auth/components/LoginClassroom';
import { PageTransition } from '@/components/shared/PageTransition';
import { PublicAccountShell } from '@/components/shared/PublicAccountShell';
import { MFA_RECOVERY_LINK_INVALID, readMfaRecoveryToken } from '@/services/login/mfaRecovery';

/**
 * Link do e-mail de recuperação do MFA (`/recuperar-mfa#token`). O token fica só em
 * memória: sai da barra de endereço logo ao abrir. A tela é o login de sempre, mas o
 * envio abre o recadastro do app autenticador em vez do login.
 */
export default function MfaRecovery() {
  const [token] = useState(() => readMfaRecoveryToken(window.location.hash));

  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  if (!token) {
    return (
      <PublicAccountShell
        titleId="mfa-recovery-title"
        title={<>Link <em>indisponível</em></>}
        lead={MFA_RECOVERY_LINK_INVALID}
        character={{ expression: 'open', speech: 'Vamos pedir outro link?' }}
      >
        <Link className="pas-cta" to="/login">Ir para o login</Link>
      </PublicAccountShell>
    );
  }

  return (
    <PageTransition>
      <LoginClassroom recoveryToken={token} />
    </PageTransition>
  );
}
