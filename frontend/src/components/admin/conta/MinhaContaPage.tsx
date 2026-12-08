import { useState } from 'react';
import { MailPlus } from 'lucide-react';
import { InfoCard } from '@/components/ui/visuals/InfoCard';
import { AdminCardHeading, AdminPageHeader } from '@/components/admin/AdminListLayout';
import { ParameterToggle } from '@/components/admin/CompanyParametersTab';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { AcessibilidadeConta } from './AcessibilidadeConta';
import { LoginGoogleConta } from './LoginGoogleConta';
import { definirPreferenciaRelatorio, obterPreferenciaRelatorio, type PreferenciaRelatorioEmail } from '@/services/relatoriosEmail';

const TEXTOS: Record<PreferenciaRelatorioEmail['tipo'], { titulo: string; descricao: string; rodape: string }> = {
  semanal_professor: {
    titulo: 'Receber resumo semanal das turmas',
    descricao: 'Toda segunda-feira, um e-mail com a semana de cada turma: alunos ativos, aulas, partidas, tarefas, desafio da semana e certificados.',
    rodape: 'O resumo cita alunos só pelo primeiro nome. Também dá para desligar pelo link no fim de cada e-mail.',
  },
  mensal_escola: {
    titulo: 'Receber relatório mensal da escola',
    descricao: 'No dia 1 de cada mês, um e-mail com os indicadores do mês anterior e a comparação entre turmas, sem dados individuais de alunos.',
    rodape: 'Só você decide se recebe. Também dá para desligar pelo link no fim de cada e-mail.',
  },
};

/** Minha conta no console: preferências da própria pessoa (hoje, os relatórios por e-mail). */
export function MinhaContaPage() {
  const { user } = useCurrentUser();
  const recebe = user?.role === 'teacher' || user?.role === 'admin';
  return (
    <section className="admin-console-settings">
      <div className="app-page admin-page-content">
        <AdminPageHeader title="Minha conta" description="Preferências da sua conta. Valem só para você." />
        {recebe ? <PreferenciaRelatorio /> : (
          <InfoCard raised>
            <AdminCardHeading title="E-mails da SecurePlay" description="Relatórios agendados enviados para o e-mail da conta." icon={<MailPlus size={19} />} />
            <InfoCard.Footer><span>Esta conta não recebe relatórios agendados por e-mail.</span></InfoCard.Footer>
          </InfoCard>
        )}
        <LoginGoogleConta />
        <AcessibilidadeConta />
      </div>
    </section>
  );
}

function PreferenciaRelatorio() {
  const query = useCachedQuery('relatorios-email:preferencia', obterPreferenciaRelatorio, { staleTime: 0 });
  const [atual, setAtual] = useState<PreferenciaRelatorioEmail | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState<{ texto: string; erro?: boolean } | null>(null);
  const preferencia = atual ?? query.data;

  const alternar = async (ativo: boolean) => {
    if (!preferencia || salvando) return;
    setSalvando(true);
    setMensagem(null);
    setAtual({ ...preferencia, ativo });
    try {
      setAtual(await definirPreferenciaRelatorio(ativo));
      setMensagem({ texto: ativo ? 'Você volta a receber o e-mail.' : 'Pronto: você não recebe mais este e-mail.' });
    } catch {
      setAtual(preferencia);
      setMensagem({ texto: 'Não foi possível salvar agora. Tente de novo em instantes.', erro: true });
    } finally {
      setSalvando(false);
    }
  };

  if (query.loading && !preferencia) return <LoadingIndicator label="Carregando preferências" />;
  if (!preferencia) return <p role="alert">Não foi possível carregar as preferências. <button type="button" onClick={query.refetch}>Tentar novamente</button></p>;
  const textos = TEXTOS[preferencia.tipo];
  return (
    <>
      <InfoCard raised>
        <AdminCardHeading title="E-mails da SecurePlay" description="Relatórios agendados enviados para o e-mail da sua conta." icon={<MailPlus size={19} />} />
        <fieldset className="settings-toggle-fieldset" disabled={salvando}>
          <InfoCard.Section className="settings-toggle-list">
            <ParameterToggle title={textos.titulo} description={textos.descricao} checked={preferencia.ativo} disabled={salvando} onChange={(valor) => void alternar(valor)} />
          </InfoCard.Section>
        </fieldset>
        <InfoCard.Footer><span>{textos.rodape}</span></InfoCard.Footer>
      </InfoCard>
      {mensagem && <AdminFeedback variant={mensagem.erro ? 'error' : 'success'}>{mensagem.texto}</AdminFeedback>}
    </>
  );
}
