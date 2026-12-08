import { LoginClassroom } from '@/auth/components/LoginClassroom';
import { PageTransition } from '@/components/shared/PageTransition';

/** `googleReturn`: /login/google, a volta do "Entrar com Google". */
export default function Login({ googleReturn = false }: { googleReturn?: boolean }) {
  return (
    <PageTransition>
      <LoginClassroom googleReturn={googleReturn} />
    </PageTransition>
  );
}
