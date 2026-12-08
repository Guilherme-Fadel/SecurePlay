import { useState } from 'react';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { getUserGoogleLink, googleAdminError, removeUserGoogleLink, type GoogleLinkStatus } from '@/services/login/google';
import { dataHora } from './acessoFormat';
import './usuario-atividade.css';

/** Ficha do usuário (direção da escola): vínculo com o Google e a remoção dele. */
export function UsuarioLoginGooglePanel({ usuarioId }: { usuarioId: number }) {
  const { data, loading, error, refetch } = useCachedQuery(adminQueryKey('users', undefined, { loginGoogle: usuarioId }), () => getUserGoogleLink(usuarioId));
  const [atual, setAtual] = useState<GoogleLinkStatus | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string } | null>(null);
  const status = atual ?? data;

  if (loading && !status) return null;
  if (error && !status) return <section className="usuario-atividade" role="alert">Não foi possível carregar o login com Google. <AppButton variant="ghost" size="sm" onClick={refetch}>Tentar novamente</AppButton></section>;
  if (!status || (!status.vinculado && !aviso)) return null;

  const remover = async () => {
    setOcupado(true);
    setAviso(null);
    try {
      setAtual(await removeUserGoogleLink(usuarioId));
      setConfirmando(false);
      setAviso({ erro: false, texto: 'Vínculo removido e sessões abertas encerradas. A pessoa entra com e-mail e senha, ou vincula de novo pelo Google.' });
    } catch (e) {
      setAviso({ erro: true, texto: googleAdminError(e, 'Não foi possível remover o vínculo agora.') });
    } finally {
      setOcupado(false);
    }
  };

  return <section className="usuario-atividade">
    <header><h2>Login com Google</h2><p>Conta Google da escola usada por esta pessoa para entrar. Remover o vínculo não apaga a conta.</p></header>
    {status.vinculado && <dl className="usuario-atividade-acessos">
      <div><dt>Conta Google</dt><dd><strong>{status.email ?? 'Vinculada'}</strong><small>Desde {dataHora(status.criadoEm)}</small></dd></div>
      <div><dt>Último uso</dt><dd><strong>{dataHora(status.ultimoUsoEm)}</strong></dd></div>
    </dl>}
    {status.vinculado && (confirmando
      ? <p className="usuario-atividade-nota">Remover o vínculo com {status.email ?? 'a conta Google'}?{' '}
        <AppButton size="sm" disabled={ocupado} onClick={() => void remover()}>{ocupado ? 'Removendo…' : 'Remover vínculo'}</AppButton>{' '}
        <AppButton variant="ghost" size="sm" disabled={ocupado} onClick={() => setConfirmando(false)}>Cancelar</AppButton></p>
      : <AppButton variant="ghost" size="sm" onClick={() => { setAviso(null); setConfirmando(true); }}>Remover vínculo com o Google</AppButton>)}
    {aviso && <p className="usuario-atividade-nota" role={aviso.erro ? 'alert' : 'status'}>{aviso.texto}</p>}
  </section>;
}
