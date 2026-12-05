import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { obterCertificadoDoModulo, rotasCertificado } from '@/services/certificados';
import { isAxiosError } from 'axios';

/** Módulo concluído: abre o certificado (a API emite na hora para quem concluiu antes dele existir). */
export function ModuleCertificateAction({ moduloId }: { moduloId: number }) {
  const navigate = useNavigate();
  const [abrindo, setAbrindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const abrir = async () => {
    setAbrindo(true);
    setErro(null);
    try {
      const certificado = await obterCertificadoDoModulo(moduloId);
      navigate(rotasCertificado.aluno(certificado.id));
    } catch (error) {
      const message: unknown = isAxiosError(error) ? (error.response?.data as { message?: unknown } | undefined)?.message : null;
      setErro(typeof message === 'string' && message ? message : 'Não foi possível abrir o certificado agora. Tente de novo.');
      setAbrindo(false);
    }
  };
  return (
    <div className="mv-hero-cert">
      <AppButton variant="chunky" tone="yellow" size="md" disabled={abrindo} onClick={() => void abrir()}>
        {abrindo ? 'Abrindo…' : 'Ver certificado'}
      </AppButton>
      {erro && <p className="mv-hero-cert-erro" role="alert">{erro}</p>}
    </div>
  );
}
