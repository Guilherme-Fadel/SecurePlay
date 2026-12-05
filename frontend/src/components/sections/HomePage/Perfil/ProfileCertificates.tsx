import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { dataPorExtenso, listarMeusCertificados, rotasCertificado, type Certificado } from '@/services/certificados';

type Estado = { status: 'carregando' } | { status: 'pronto'; itens: Certificado[] } | { status: 'erro' };

/** Meus certificados: um por módulo concluído; a própria API emite os que faltam. */
export function ProfileCertificates({ onOpenLearn }: { onOpenLearn: () => void }) {
  const [estado, setEstado] = useState<Estado>({ status: 'carregando' });
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    let ativo = true;
    setEstado({ status: 'carregando' });
    listarMeusCertificados().then(
      (itens) => { if (ativo) setEstado({ status: 'pronto', itens }); },
      () => { if (ativo) setEstado({ status: 'erro' }); },
    );
    return () => { ativo = false; };
  }, [tentativa]);

  return (
    <section className="pv-card pv-certs" aria-labelledby="pv-certs-title" aria-busy={estado.status === 'carregando' || undefined}>
      <header className="pv-card-head">
        <div>
          <p className="pv-eyebrow">Módulos concluídos</p>
          <h2 id="pv-certs-title" className="pv-display pv-card-title">Meus certificados</h2>
        </div>
        {estado.status === 'pronto' && estado.itens.length > 0 && (
          <small className="pv-muted">{estado.itens.length === 1 ? '1 certificado' : `${estado.itens.length} certificados`}</small>
        )}
      </header>
      <div className="pv-card-body">
        {estado.status === 'carregando' && <><span className="pv-skeleton is-title" /><span className="pv-skeleton" /></>}
        {estado.status === 'erro' && (
          <div className="pv-certs-erro">
            <p className="pv-inline-error" role="alert">Não foi possível carregar seus certificados agora.</p>
            <AppButton variant="chunky" tone="ghost" size="sm" onClick={() => setTentativa((n) => n + 1)}>Tentar novamente</AppButton>
          </div>
        )}
        {estado.status === 'pronto' && !estado.itens.length && (
          <div className="pv-card-foot pv-certs-vazio">
            <span className="pv-muted">Conclua todas as aulas de um módulo para ganhar o certificado dele.</span>
            <AppButton variant="chunky" tone="ghost" size="sm" onClick={onOpenLearn}>Ir para Aprender</AppButton>
          </div>
        )}
        {estado.status === 'pronto' && estado.itens.length > 0 && (
          <ul className="pv-certs-list">
            {estado.itens.map((certificado) => (
              <li key={certificado.id}>
                <div>
                  <strong>{certificado.modulo_titulo}</strong>
                  <span className="pv-muted">
                    {certificado.revogado ? 'Revogado' : `Concluído em ${dataPorExtenso(certificado.concluido_em)}`}
                  </span>
                </div>
                <Link className="pv-certs-link" to={rotasCertificado.aluno(certificado.id)}>Ver certificado</Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
