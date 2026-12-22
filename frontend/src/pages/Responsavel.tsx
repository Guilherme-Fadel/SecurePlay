import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { PageTransition } from '@/components/shared/PageTransition';
import { BrandMark } from '@/components/shared/BrandMark';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { readHashToken } from '@/components/shared/publicAccountMessages';
import { dataPorExtenso, rotasCertificado } from '@/services/certificados';
import {
  confirmarResponsavel,
  descadastrarResponsavel,
  obterRelatorio,
  type RelatorioDoAluno,
} from '@/services/responsaveis';
import './legal-pages.css';
import './responsavel-page.css';

type Estado<T> = { status: 'ocioso' } | { status: 'carregando' } | { status: 'pronto'; dado: T } | { status: 'erro'; codigo?: number };

const codigoDoErro = (error: unknown) => (isAxiosError(error) ? error.response?.status : undefined);

/**
 * Páginas do responsável abertas por link de e-mail: fora dos buscadores e sem
 * mandar o endereço (com o token) como Referer para outros sites.
 */
function useSemRastro() {
  useEffect(() => {
    const metas = [
      ['robots', 'noindex, nofollow'],
      ['referrer', 'no-referrer'],
    ].map(([name, content]) => {
      const meta = document.createElement('meta');
      meta.name = name;
      meta.content = content;
      meta.dataset.responsavel = 'pagina';
      document.head.appendChild(meta);
      return meta;
    });
    return () => metas.forEach((meta) => meta.remove());
  }, []);
}

/** Mesma moldura das páginas públicas (Privacidade, Termos, certificado). */
export function Moldura({ children, acoes }: { children: ReactNode; acoes?: ReactNode }) {
  useSemRastro();
  return (
    <PageTransition>
      <div className="lgp resp-pagina">
        <header className="lgp-top">
          <Link to="/" className="lgp-brand" aria-label="SecurePlay, página inicial" rel="noreferrer">
            <BrandMark variant="horizontal" decorative />
          </Link>
          {acoes}
        </header>
        <main className="lgp-main">{children}</main>
      </div>
    </PageTransition>
  );
}

export function Mensagem({ titulo, children, eyebrow = 'Comunicação com a família' }: { titulo: string; children: ReactNode; eyebrow?: string }) {
  return (
    <section className="resp-estado" aria-labelledby="resp-estado-titulo" role="status">
      <p className="lgp-eyebrow">{eyebrow}</p>
      <h1 id="resp-estado-titulo" className="sp-display lgp-title resp-estado-titulo">{titulo}</h1>
      <div className="resp-estado-texto">{children}</div>
    </section>
  );
}

const PECA_DE_NOVO = 'Peça à escola para reenviar a confirmação. Cada link vale por 7 dias e só pode ser usado uma vez.';

/** /responsavel/confirmar#token — o responsável lê o que vai receber e confirma (double opt-in). */
export function ConfirmarResponsavelPage() {
  const [token] = useState(readHashToken);
  const [estado, setEstado] = useState<Estado<string | null>>({ status: 'ocioso' });
  const confirmar = async () => {
    if (estado.status === 'carregando') return;
    setEstado({ status: 'carregando' });
    try {
      const { primeiro_nome } = await confirmarResponsavel(token);
      window.history.replaceState(null, '', '/responsavel/confirmar');
      setEstado({ status: 'pronto', dado: primeiro_nome });
    } catch (error) {
      setEstado({ status: 'erro', codigo: codigoDoErro(error) });
    }
  };

  if (!token) return <Moldura><Mensagem titulo="Link incompleto"><p>Abra o link direto do e-mail que a escola enviou. {PECA_DE_NOVO}</p></Mensagem></Moldura>;
  if (estado.status === 'pronto') return (
    <Moldura>
      <Mensagem titulo="Tudo certo">
        <p>A partir da próxima segunda-feira, você recebe o resumo semanal {estado.dado ? `de ${estado.dado}` : 'do aluno'} neste e-mail.</p>
        <p>Para parar de receber, use o link “Cancelar os resumos” no fim de qualquer e-mail.</p>
      </Mensagem>
    </Moldura>
  );
  return (
    <Moldura>
      <article className="lgp-doc resp-doc" aria-labelledby="resp-confirmar-titulo">
        <p className="lgp-eyebrow">Comunicação com a família</p>
        <h1 id="resp-confirmar-titulo" className="sp-display lgp-title resp-titulo">Confirmar os resumos semanais</h1>
        <div className="lgp-body resp-texto">
          <p className="legal-intro">A escola cadastrou este e-mail como responsável por um aluno na SecurePlay, a plataforma de educação em segurança digital usada pela escola, com aulas curtas e jogos.</p>
          <section aria-labelledby="resp-o-que">
            <h2 id="resp-o-que">O que você vai receber</h2>
            <p>Toda segunda-feira, um e-mail com a semana do aluno: aulas concluídas, partidas de jogos, XP, tarefas da turma feitas ou atrasadas, medalha do desafio da semana e certificados novos, com um link para o relatório completo (vale por 14 dias, só leitura).</p>
          </section>
          <section aria-labelledby="resp-o-que-nao">
            <h2 id="resp-o-que-nao">O que não fazemos</h2>
            <p>Não mostramos dados de colegas, não usamos este e-mail para outra finalidade e nunca pedimos senha por e-mail. Você pode cancelar quando quiser pelo link no fim de cada e-mail.</p>
          </section>
        </div>
        {estado.status === 'erro' && (
          <p className="resp-erro" role="alert">
            {estado.codigo === 429 ? 'Muitas tentativas seguidas. Aguarde um minuto e tente de novo.' : estado.codigo === 404 || estado.codigo === 400 ? `Este link venceu ou já foi usado. ${PECA_DE_NOVO}` : 'Não foi possível confirmar agora. Tente de novo em instantes.'}
          </p>
        )}
        <div className="resp-acoes">
          <button type="button" className="lgp-btn lgp-btn--primary" disabled={estado.status === 'carregando'} onClick={() => void confirmar()}>
            {estado.status === 'carregando' ? 'Confirmando…' : 'Confirmar e receber os resumos'}
          </button>
        </div>
      </article>
    </Moldura>
  );
}

/** /responsavel/descadastrar#token — um clique: o link do e-mail já descadastra, sem login. */
export function DescadastrarResponsavelPage() {
  const [token] = useState(readHashToken);
  const [estado, setEstado] = useState<Estado<true>>(token ? { status: 'carregando' } : { status: 'erro', codigo: 404 });
  const iniciado = useRef(false);
  useEffect(() => {
    if (!token || iniciado.current) return;
    iniciado.current = true;
    descadastrarResponsavel(token).then(
      () => { window.history.replaceState(null, '', '/responsavel/descadastrar'); setEstado({ status: 'pronto', dado: true }); },
      (error: unknown) => setEstado({ status: 'erro', codigo: codigoDoErro(error) }),
    );
  }, [token]);

  if (estado.status === 'carregando' || estado.status === 'ocioso') return <Moldura><div className="resp-estado"><LoadingIndicator label="Cancelando os resumos" /></div></Moldura>;
  if (estado.status === 'pronto') return (
    <Moldura>
      <Mensagem titulo="Resumos cancelados">
        <p>Este e-mail não recebe mais nenhuma mensagem da SecurePlay sobre o aluno, e os links de relatório já enviados deixaram de funcionar.</p>
        <p>Se foi engano, peça à escola para cadastrar seu e-mail de novo.</p>
      </Mensagem>
    </Moldura>
  );
  return (
    <Moldura>
      <Mensagem titulo="Não foi possível cancelar">
        <p>{estado.codigo === 429 ? 'Muitas tentativas seguidas. Aguarde um minuto e abra o link de novo.' : estado.codigo === 404 || estado.codigo === 400 ? 'Este link não é válido. Use o link “Cancelar os resumos” do e-mail mais recente ou peça à escola para remover seu e-mail.' : 'Tente de novo em instantes.'}</p>
      </Mensagem>
    </Moldura>
  );
}

const SITUACAO_TAREFA: Record<RelatorioDoAluno['tarefas'][number]['situacao'], string> = {
  feita: 'Feita',
  pendente: 'No prazo',
  atrasada: 'Atrasada',
};

function dataCurta(iso: string) {
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
}

function Secao({ id, titulo, vazio, children }: { id: string; titulo: string; vazio?: string; children?: ReactNode }) {
  return (
    <section className="resp-secao" aria-labelledby={id}>
      <h2 id={id}>{titulo}</h2>
      {vazio ? <p className="resp-vazio">{vazio}</p> : children}
    </section>
  );
}

function Relatorio({ dado }: { dado: RelatorioDoAluno }) {
  const { aluno } = dado;
  const onde = [aluno.escola, aluno.turma ? `Turma ${aluno.turma}` : null].filter(Boolean).join(' · ');
  return (
    <article className="lgp-doc resp-doc resp-relatorio" aria-labelledby="resp-relatorio-titulo">
      <p className="lgp-eyebrow">Relatório do aluno</p>
      <h1 id="resp-relatorio-titulo" className="sp-display lgp-title resp-titulo">{aluno.primeiro_nome}</h1>
      {onde && <p className="resp-onde">{onde}</p>}
      <p className="resp-gerado">Gerado em {dataPorExtenso(dado.gerado_em)}.</p>

      <Secao id="resp-semana" titulo="Últimos 7 dias">
        <dl className="resp-numeros">
          <div><dt>Aulas concluídas</dt><dd>{dado.ultimos_7_dias.aulas_concluidas}</dd></div>
          <div><dt>Partidas de jogos</dt><dd>{dado.ultimos_7_dias.jogos_jogados}</dd></div>
          <div><dt>XP ganho</dt><dd>{dado.ultimos_7_dias.xp_ganho}</dd></div>
        </dl>
      </Secao>

      <Secao id="resp-modulos" titulo="Progresso por módulo" vazio={dado.modulos.length ? undefined : 'Nenhum módulo disponível ainda.'}>
        <ul className="resp-lista">
          {dado.modulos.map((modulo) => (
            <li key={modulo.titulo} className="resp-modulo">
              <span className="resp-item-titulo">{modulo.titulo}</span>
              <span className="resp-item-meta">{modulo.concluidas} de {modulo.total} aulas</span>
              <span className="resp-barra" role="progressbar" aria-label={`Progresso em ${modulo.titulo}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={modulo.percentual}>
                <span style={{ width: `${modulo.percentual}%` }} />
              </span>
            </li>
          ))}
        </ul>
      </Secao>

      <Secao id="resp-aulas" titulo="Últimas aulas concluídas" vazio={dado.ultimas_aulas.length ? undefined : 'Nenhuma aula concluída ainda.'}>
        <ul className="resp-lista">
          {dado.ultimas_aulas.map((aula, indice) => (
            <li key={`${aula.titulo}-${indice}`}>
              <span className="resp-item-titulo">{aula.titulo}</span>
              <span className="resp-item-meta">{aula.modulo}{aula.concluida_em ? ` · ${dataCurta(aula.concluida_em)}` : ''}</span>
            </li>
          ))}
        </ul>
      </Secao>

      <Secao id="resp-jogos" titulo={`Jogos nos últimos ${dado.jogos.dias} dias`} vazio={dado.jogos.jogos.length ? undefined : 'Nenhuma partida concluída no período.'}>
        <ul className="resp-lista">
          {dado.jogos.jogos.map((jogo) => (
            <li key={jogo.titulo}>
              <span className="resp-item-titulo">{jogo.titulo}</span>
              <span className="resp-item-meta">{jogo.partidas} {jogo.partidas === 1 ? 'partida' : 'partidas'}</span>
            </li>
          ))}
        </ul>
      </Secao>

      <Secao id="resp-tarefas" titulo="Tarefas da turma" vazio={dado.tarefas.length ? undefined : 'Nenhuma tarefa recente da turma.'}>
        <ul className="resp-lista">
          {dado.tarefas.map((tarefa, indice) => (
            <li key={`${tarefa.titulo}-${indice}`}>
              <span className="resp-item-titulo">{tarefa.titulo}</span>
              <span className="resp-item-meta">
                <span className={`resp-situacao is-${tarefa.situacao}`}>{SITUACAO_TAREFA[tarefa.situacao]}</span> · prazo {dataCurta(tarefa.prazo)}
              </span>
            </li>
          ))}
        </ul>
      </Secao>

      <Secao id="resp-certificados" titulo="Certificados" vazio={dado.certificados.length ? undefined : 'O certificado sai quando o aluno conclui todas as aulas de um módulo.'}>
        <ul className="resp-lista">
          {dado.certificados.map((certificado) => (
            <li key={certificado.codigo}>
              <span className="resp-item-titulo">{certificado.modulo}</span>
              <span className="resp-item-meta">
                {dataPorExtenso(certificado.concluido_em)} · <Link to={rotasCertificado.verificar(certificado.codigo)} className="resp-link" rel="noreferrer">verificar {certificado.codigo}</Link>
              </span>
            </li>
          ))}
        </ul>
      </Secao>

      <p className="resp-rodape">
        Link de só leitura, válido até {dataPorExtenso(dado.expira_em)}. Não encaminhe: ele mostra o progresso de {aluno.primeiro_nome}.
      </p>
    </article>
  );
}

/** /responsavel/relatorio/:token — página para ler e imprimir; nada além do token na URL. */
export function RelatorioResponsavelPage() {
  const { token } = useParams();
  const [estado, setEstado] = useState<Estado<RelatorioDoAluno>>({ status: 'carregando' });
  useEffect(() => {
    if (!token) { setEstado({ status: 'erro', codigo: 404 }); return; }
    let ativo = true;
    setEstado({ status: 'carregando' });
    obterRelatorio(token).then(
      (dado) => { if (ativo) setEstado({ status: 'pronto', dado }); },
      (error: unknown) => { if (ativo) setEstado({ status: 'erro', codigo: codigoDoErro(error) }); },
    );
    return () => { ativo = false; };
  }, [token]);

  const acoes = estado.status === 'pronto'
    ? <button type="button" className="lgp-back resp-imprimir" onClick={() => window.print()}>Imprimir ou salvar em PDF</button>
    : undefined;
  return (
    <Moldura acoes={acoes}>
      {estado.status === 'carregando' && <div className="resp-estado"><LoadingIndicator label="Carregando o relatório" /></div>}
      {estado.status === 'erro' && (
        <Mensagem titulo={estado.codigo === 429 ? 'Muitas consultas seguidas' : 'Link indisponível'}>
          <p>{estado.codigo === 429 ? 'Aguarde um minuto e abra o link de novo.' : estado.codigo === 404 ? 'Este link venceu ou não é válido. Os links do relatório valem por 14 dias; o próximo resumo semanal traz um novo.' : 'Não foi possível carregar agora. Tente de novo em instantes.'}</p>
        </Mensagem>
      )}
      {estado.status === 'pronto' && <>
        {estado.dado.previa_da_gestao && <p className="resp-previa" role="note">Prévia da gestão: este link vale por 1 hora. O responsável recebe o próprio link no resumo semanal.</p>}
        <Relatorio dado={estado.dado} />
      </>}
    </Moldura>
  );
}
