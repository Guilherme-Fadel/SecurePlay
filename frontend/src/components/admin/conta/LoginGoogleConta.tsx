import { useState, type FormEvent } from 'react';
import { InfoCard } from '@/components/ui/visuals/InfoCard';
import { AdminCardHeading } from '@/components/admin/AdminListLayout';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { GoogleG } from '@/auth/components/LoginGoogle';
import { dataHora } from '@/components/admin/usuarios/acessoFormat';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { getOwnGoogleLink, googleAdminError, unlinkOwnGoogle, type GoogleLinkStatus } from '@/services/login/google';

/** Minha conta: vínculo com a conta Google da escola e o desvínculo com a senha atual. */
export function LoginGoogleConta() {
  const query = useCachedQuery('conta:login-google', getOwnGoogleLink, { staleTime: 0 });
  const [atual, setAtual] = useState<GoogleLinkStatus | null>(null);
  const [senha, setSenha] = useState('');
  const [confirmando, setConfirmando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState<{ texto: string; erro?: boolean } | null>(null);
  const status = atual ?? query.data;

  const feedback = mensagem && <AdminFeedback variant={mensagem.erro ? 'error' : 'success'}>{mensagem.texto}</AdminFeedback>;
  // Sem o Google ligado para a escola e sem vínculo, não há nada a mostrar.
  if (!status || (!status.disponivel && !status.vinculado)) return feedback || null;

  const desvincular = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (salvando || !senha) return;
    setSalvando(true);
    setMensagem(null);
    try {
      setAtual(await unlinkOwnGoogle(senha));
      setConfirmando(false);
      setMensagem({ texto: 'Conta Google desvinculada. Para entrar, use seu e-mail e sua senha.' });
    } catch (error) {
      setMensagem({ texto: googleAdminError(error, 'Não foi possível desvincular agora. Tente de novo em instantes.'), erro: true });
    } finally {
      setSenha('');
      setSalvando(false);
    }
  };

  return (
    <>
      <InfoCard raised>
        <AdminCardHeading title="Conta Google da escola" description="Entrar com o Google usando a conta do Google Workspace da sua escola." icon={<GoogleG size={17} />} />
        <InfoCard.Section>
          {status.vinculado ? (
            <div className="settings-toggle-row">
              <span className="settings-toggle-copy">
                <strong>Vinculada a {status.email ?? 'uma conta Google'}</strong>
                <small>Desde {dataHora(status.criadoEm)}. Último uso: {dataHora(status.ultimoUsoEm)}.</small>
              </span>
              {!confirmando && <AppButton variant="ghost" size="sm" onClick={() => { setMensagem(null); setConfirmando(true); }}>Desvincular</AppButton>}
            </div>
          ) : (
            <p className="settings-toggle-copy">
              <small>Ainda sem vínculo. Na tela de login, use “Entrar com Google” com a conta Google da escola que tem o mesmo e-mail desta conta. O vínculo é feito nesse primeiro acesso.</small>
            </p>
          )}
          {status.vinculado && confirmando && (
            <form className="admin-form-grid" onSubmit={(event) => void desvincular(event)}>
              <label className="admin-console-setting-field">
                <span>Senha atual</span>
                <input className="app-text-input" type="password" autoComplete="current-password" value={senha} required maxLength={256} onChange={(event) => setSenha(event.target.value)} />
              </label>
              <div className="admin-console-setting-actions">
                <AppButton variant="ghost" disabled={salvando} onClick={() => { setConfirmando(false); setSenha(''); }}>Cancelar</AppButton>
                <AppButton type="submit" disabled={salvando || !senha}>{salvando ? 'Desvinculando…' : 'Desvincular conta Google'}</AppButton>
              </div>
            </form>
          )}
        </InfoCard.Section>
        <InfoCard.Footer><span>A verificação em duas etapas continua valendo quando você entra com o Google.</span></InfoCard.Footer>
      </InfoCard>
      {feedback}
    </>
  );
}
