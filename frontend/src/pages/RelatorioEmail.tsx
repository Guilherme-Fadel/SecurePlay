import { useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { readHashToken } from '@/components/shared/publicAccountMessages';
import { descadastrarRelatorio, type TipoRelatorioEmail } from '@/services/relatoriosEmail';
import { Mensagem, Moldura } from './Responsavel';
import './legal-pages.css';
import './responsavel-page.css';

type Estado = { status: 'carregando' } | { status: 'pronto'; tipo: TipoRelatorioEmail } | { status: 'erro'; codigo?: number };

const EYEBROW = 'Relatórios por e-mail';
const NOME: Record<TipoRelatorioEmail, string> = {
  semanal_professor: 'o resumo semanal das turmas',
  mensal_escola: 'o relatório mensal da escola',
};

/** /relatorios/descadastrar#token — um clique: o link do e-mail já desliga o relatório, sem login. */
export function DescadastrarRelatorioPage() {
  const [token] = useState(readHashToken);
  const [estado, setEstado] = useState<Estado>(token ? { status: 'carregando' } : { status: 'erro', codigo: 404 });
  const iniciado = useRef(false);
  useEffect(() => {
    if (!token || iniciado.current) return;
    iniciado.current = true;
    descadastrarRelatorio(token).then(
      ({ tipo }) => { window.history.replaceState(null, '', '/relatorios/descadastrar'); setEstado({ status: 'pronto', tipo }); },
      (error: unknown) => setEstado({ status: 'erro', codigo: isAxiosError(error) ? error.response?.status : undefined }),
    );
  }, [token]);

  if (estado.status === 'carregando') return <Moldura><div className="resp-estado"><LoadingIndicator label="Desligando o e-mail" /></div></Moldura>;
  if (estado.status === 'pronto') return (
    <Moldura>
      <Mensagem eyebrow={EYEBROW} titulo="E-mail desligado">
        <p>Você não recebe mais {NOME[estado.tipo]} da SecurePlay.</p>
        <p>Se foi engano, é só religar em Minha conta, no console.</p>
      </Mensagem>
    </Moldura>
  );
  return (
    <Moldura>
      <Mensagem eyebrow={EYEBROW} titulo="Não foi possível desligar">
        <p>{estado.codigo === 429 ? 'Muitas tentativas seguidas. Aguarde um minuto e abra o link de novo.' : estado.codigo === 404 || estado.codigo === 400 ? 'Este link não é válido. Use o link do fim do e-mail mais recente ou desligue em Minha conta, no console.' : 'Tente de novo em instantes.'}</p>
      </Mensagem>
    </Moldura>
  );
}
