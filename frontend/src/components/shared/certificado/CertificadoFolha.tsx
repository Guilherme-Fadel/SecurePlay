import { BrandMark } from '@/components/shared/BrandMark';
import { dataPorExtenso, rotasCertificado, type Certificado } from '@/services/certificados';
import './certificado.css';

/** Folha A4 paisagem do certificado. Todo dado do aluno entra como texto do React (nada de HTML). */
export function CertificadoFolha({ certificado }: { certificado: Certificado }) {
  const { nome_aluno, modulo_titulo, turma_nome, escola_nome, codigo, concluido_em, revogado } = certificado;
  const enderecoVerificacao = `${window.location.host}${rotasCertificado.verificar()}`;
  return (
    <article className={`cert-folha${revogado ? ' is-revogado' : ''}`} aria-label={`Certificado do módulo ${modulo_titulo}`}>
      <div className="cert-moldura">
        <header className="cert-topo">
          <BrandMark variant="horizontal" tone="blue" decorative className="cert-marca" />
          <p className="cert-tipo">Certificado de conclusão</p>
        </header>

        <div className="cert-corpo">
          <p className="cert-frase">Certificamos que</p>
          <h1 className="sp-display cert-nome">{nome_aluno}</h1>
          <p className="cert-frase">concluiu todas as aulas do módulo</p>
          <p className="cert-modulo">{modulo_titulo}</p>
          <p className="cert-detalhe">
            em {dataPorExtenso(concluido_em)}
            {turma_nome && <>, na turma {turma_nome}</>}
            {escola_nome && <> · {escola_nome}</>}
          </p>
        </div>

        <footer className="cert-rodape">
          <p className="cert-emissor">
            Emitido pela plataforma SecurePlay{escola_nome ? <> para {escola_nome}</> : null}.
          </p>
          <div className="cert-verificacao">
            <span className="cert-rotulo">Código de verificação</span>
            <strong className="cert-codigo">{codigo}</strong>
            <span className="cert-endereco">{enderecoVerificacao}</span>
          </div>
        </footer>
        {revogado && <p className="cert-carimbo" aria-hidden="true">Revogado</p>}
      </div>
    </article>
  );
}
