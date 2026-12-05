import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { PageTransition } from '@/components/shared/PageTransition';
import { BrandMark } from '@/components/shared/BrandMark';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { CertificadoFolha } from '@/components/shared/certificado/CertificadoFolha';
import { parseContentSegment } from '@/lib/appPaths';
import {
  dataPorExtenso,
  obterCertificadoNaGestao,
  obterMeuCertificado,
  rotasCertificado,
  verificarCertificado,
  type Certificado,
  type VerificacaoCertificado,
} from '@/services/certificados';
import './legal-pages.css';
import './certificado-page.css';

type Estado<T> = { status: 'carregando' } | { status: 'pronto'; dado: T } | { status: 'erro'; codigo?: number };

/** Carrega quando há chave; sem chave (id inválido na URL), já é "não encontrado". */
function useCarregar<A, T>(argumento: A | null, chave: string, carregar: (argumento: A) => Promise<T>): Estado<T> {
  const [estado, setEstado] = useState<Estado<T>>({ status: 'carregando' });
  const carregarRef = useRef(carregar);
  carregarRef.current = carregar;
  useEffect(() => {
    if (argumento === null) {
      setEstado({ status: 'erro', codigo: 404 });
      return;
    }
    let ativo = true;
    setEstado({ status: 'carregando' });
    carregarRef.current(argumento).then(
      (dado) => { if (ativo) setEstado({ status: 'pronto', dado }); },
      (error: unknown) => { if (ativo) setEstado({ status: 'erro', codigo: isAxiosError(error) ? error.response?.status : undefined }); },
    );
    return () => { ativo = false; };
  }, [argumento, chave]);
  return estado;
}

/** A4 paisagem sem margem só enquanto a página do certificado está aberta (o relatório R2 usa o padrão). */
function usePaginaA4Paisagem() {
  useEffect(() => {
    const estilo = document.createElement('style');
    estilo.dataset.certificado = 'pagina';
    estilo.textContent = '@page { size: A4 landscape; margin: 0; }';
    document.head.appendChild(estilo);
    return () => estilo.remove();
  }, []);
}

/** Moldura das páginas públicas (Privacidade, Termos, 404): marca no topo e conteúdo. */
function Moldura({ voltar, children }: { voltar?: ReactNode; children: ReactNode }) {
  return (
    <PageTransition>
      <div className="lgp cert-pagina">
        <header className="lgp-top">
          <Link to="/" className="lgp-brand" aria-label="SecurePlay, página inicial">
            <BrandMark variant="horizontal" decorative />
          </Link>
          {voltar}
        </header>
        <main className="lgp-main">{children}</main>
      </div>
    </PageTransition>
  );
}

function CertificadoTela({ estado, voltar }: { estado: Estado<Certificado>; voltar: ReactNode }) {
  usePaginaA4Paisagem();
  return (
    <Moldura voltar={voltar}>
      {estado.status === 'carregando' && <div className="cert-estado"><LoadingIndicator label="Carregando o certificado" /></div>}
      {estado.status === 'erro' && (
        <section className="cert-estado" aria-labelledby="cert-erro-titulo">
          <p className="lgp-eyebrow">Certificado</p>
          <h1 id="cert-erro-titulo" className="sp-display lgp-title cert-estado-titulo">
            {estado.codigo === 404 ? 'Certificado não encontrado' : 'O certificado não carregou'}
          </h1>
          <p className="cert-estado-texto">
            {estado.codigo === 404 ? 'Confira o link ou abra o certificado pela lista de certificados.' : 'Tente de novo em instantes.'}
          </p>
        </section>
      )}
      {estado.status === 'pronto' && <>
        <div className="cert-acoes">
          <div>
            <p className="lgp-eyebrow">Certificado</p>
            <p className="cert-acoes-texto">
              {estado.dado.revogado
                ? `Revogado em ${dataPorExtenso(estado.dado.revogado_em ?? estado.dado.emitido_em)}. Não vale como comprovante.`
                : 'Na janela de impressão, escolha "Salvar como PDF" para guardar o arquivo.'}
            </p>
          </div>
          {!estado.dado.revogado && (
            <button type="button" className="lgp-btn lgp-btn--primary" onClick={() => window.print()}>
              Imprimir ou salvar em PDF
            </button>
          )}
        </div>
        <CertificadoFolha certificado={estado.dado} />
      </>}
    </Moldura>
  );
}

/** /perfil/certificados/:id — o próprio aluno. */
export function CertificadoAlunoPage() {
  const id = parseContentSegment(useParams().id);
  const estado = useCarregar(id, `aluno:${id}`, obterMeuCertificado);
  return <CertificadoTela estado={estado} voltar={<Link to="/perfil" className="lgp-back">Voltar para o perfil</Link>} />;
}

/** /admin/certificados/:id — professor da turma, escola ou plataforma (escopo no servidor). */
export function CertificadoGestaoPage() {
  const id = parseContentSegment(useParams().id);
  const navigate = useNavigate();
  const estado = useCarregar(id, `gestao:${id}`, obterCertificadoNaGestao);
  const voltar = () => (window.history.length > 1 ? navigate(-1) : navigate('/admin'));
  return <CertificadoTela estado={estado} voltar={<button type="button" className="lgp-back" onClick={voltar}>Voltar ao console</button>} />;
}

function ResultadoVerificacao({ estado }: { estado: Estado<VerificacaoCertificado> }) {
  if (estado.status === 'carregando') return <LoadingIndicator label="Verificando o certificado" />;
  if (estado.status === 'erro') {
    const texto = estado.codigo === 429
      ? 'Muitas consultas seguidas. Aguarde um minuto e tente de novo.'
      : estado.codigo === 404
        ? 'Não encontramos um certificado com esse código. Confira o código impresso no certificado e tente de novo.'
        : 'Não foi possível verificar agora. Tente de novo em instantes.';
    return <p className="cert-resultado is-invalido" role="alert">{texto}</p>;
  }
  const { dado } = estado;
  const valido = dado.situacao === 'valido';
  return (
    <section className={`cert-resultado ${valido ? 'is-valido' : 'is-revogado'}`} aria-live="polite" aria-labelledby="cert-resultado-titulo">
      <p className="cert-resultado-situacao">{valido ? 'Certificado válido' : 'Certificado revogado'}</p>
      <h2 id="cert-resultado-titulo" className="cert-resultado-modulo">{dado.modulo}</h2>
      <dl className="cert-resultado-dados">
        <div><dt>Aluno</dt><dd>{dado.iniciais || '—'}</dd></div>
        <div><dt>Escola</dt><dd>{dado.escola ?? '—'}</dd></div>
        <div><dt>Concluído em</dt><dd>{dataPorExtenso(dado.concluido_em)}</dd></div>
        <div><dt>Código</dt><dd className="cert-resultado-codigo">{dado.codigo}</dd></div>
      </dl>
      <p className="cert-resultado-nota">
        {valido
          ? 'Por privacidade, mostramos só as iniciais de quem recebeu o certificado.'
          : 'Este certificado foi revogado pela plataforma e não vale como comprovante.'}
      </p>
    </section>
  );
}

/** /certificado/verificar/:codigo — pública, sem login. Só o código vai na URL. */
export function VerificarCertificadoPage() {
  const { codigo } = useParams();
  const navigate = useNavigate();
  const [digitado, setDigitado] = useState(codigo ?? '');
  const estado = useCarregar(codigo || null, `verificar:${codigo ?? ''}`, verificarCertificado);
  useEffect(() => { setDigitado(codigo ?? ''); }, [codigo]);
  const enviar = (event: FormEvent) => {
    event.preventDefault();
    const limpo = digitado.trim().toUpperCase();
    if (limpo) navigate(rotasCertificado.verificar(limpo));
  };
  return (
    <Moldura>
      <article className="lgp-doc cert-verificar" aria-labelledby="cert-verificar-titulo">
        <p className="lgp-eyebrow">Certificados SecurePlay</p>
        <h1 id="cert-verificar-titulo" className="sp-display lgp-title">Verificar certificado</h1>
        <p className="cert-verificar-lead">Digite o código impresso no rodapé do certificado, no formato <span className="cert-sem-quebra">SP-XXXXX-XXXXX</span>.</p>
        <form className="cert-verificar-form" onSubmit={enviar}>
          <label htmlFor="cert-codigo">Código do certificado</label>
          <div>
            <input
              id="cert-codigo"
              value={digitado}
              onChange={(event) => setDigitado(event.target.value)}
              placeholder="SP-XXXXX-XXXXX"
              autoComplete="off"
              spellCheck={false}
              maxLength={20}
            />
            <button type="submit" className="lgp-btn lgp-btn--primary">Verificar</button>
          </div>
        </form>
        {codigo && <ResultadoVerificacao estado={estado} />}
      </article>
    </Moldura>
  );
}
