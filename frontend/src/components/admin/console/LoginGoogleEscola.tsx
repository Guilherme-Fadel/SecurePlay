import { useEffect, useState, type FormEvent } from 'react';
import { InfoCard } from '@/components/ui/visuals/InfoCard';
import { AdminCardHeading } from '@/components/admin/AdminListLayout';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { GoogleG } from '@/auth/components/LoginGoogle';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { getSchoolGoogleDomains, googleAdminError, saveSchoolGoogleDomains } from '@/services/login/google';
import { AdminFeedback } from './AdminFeedback';

function lerLista(texto: string): string[] {
  return texto.split(/[\s,;]+/).map((item) => item.trim()).filter(Boolean);
}

/**
 * Configurações da escola: domínios do Google Workspace aceitos no "Entrar com
 * Google". Vazio = desligado para a escola. Só a direção (admin) edita.
 */
export function LoginGoogleEscola() {
  const query = useCachedQuery('escola:login-google', getSchoolGoogleDomains, { staleTime: 0 });
  const [texto, setTexto] = useState('');
  const [salvo, setSalvo] = useState<string[] | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState<{ texto: string; erro?: boolean } | null>(null);

  useEffect(() => {
    if (query.data && salvo === null) {
      setSalvo(query.data.dominios);
      setTexto(query.data.dominios.join(', '));
    }
  }, [query.data, salvo]);

  if (query.loading && !query.data) return <LoadingIndicator label="Carregando login com Google" />;
  if (!query.data || salvo === null) return null;
  const alterado = lerLista(texto).join(',') !== salvo.join(',');

  const salvar = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (salvando || !alterado) return;
    setSalvando(true);
    setMensagem(null);
    try {
      const resultado = await saveSchoolGoogleDomains(lerLista(texto));
      setSalvo(resultado.dominios);
      setTexto(resultado.dominios.join(', '));
      setMensagem({ texto: resultado.dominios.length ? 'Domínios salvos. A equipe já pode entrar com o Google.' : 'Login com Google desligado para a escola.' });
    } catch (error) {
      setMensagem({ texto: googleAdminError(error, 'Não foi possível salvar agora. Tente de novo em instantes.'), erro: true });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <InfoCard raised>
      <AdminCardHeading title="Login com Google" description="Professores, coordenação e direção entram com a conta Google da escola. Alunos continuam com usuário e senha." icon={<GoogleG size={17} />} />
      <InfoCard.Section>
        <form className="admin-form-grid" onSubmit={(event) => void salvar(event)}>
          <label className="admin-console-setting-field">
            <span>Domínios do Google Workspace da escola</span>
            <AppInput value={texto} maxLength={600} placeholder="escola.edu.br" disabled={salvando} onChange={(event) => setTexto(event.target.value)} />
            <small>Separe por vírgula. Deixe vazio para desligar. E-mails pessoais (gmail.com e outros) não são aceitos.</small>
          </label>
          <div className="admin-console-setting-actions">
            <AppButton variant="ghost" disabled={!alterado || salvando} onClick={() => { setTexto(salvo.join(', ')); setMensagem(null); }}>Restaurar</AppButton>
            <AppButton type="submit" disabled={!alterado || salvando}>{salvando ? 'Salvando…' : 'Salvar domínios'}</AppButton>
          </div>
        </form>
        {mensagem && <AdminFeedback variant={mensagem.erro ? 'error' : 'success'}>{mensagem.texto}</AdminFeedback>}
      </InfoCard.Section>
      <InfoCard.Footer>
        <span>
          {query.data.googleConfigurado
            ? 'Só entra quem já tem conta aqui com o mesmo e-mail. Nenhuma conta é criada pelo Google, e a verificação em duas etapas continua valendo.'
            : 'O login com Google ainda não foi ativado na plataforma. Os domínios ficam salvos e passam a valer quando for.'}
        </span>
      </InfoCard.Footer>
    </InfoCard>
  );
}
