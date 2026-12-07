import { useState } from 'react';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppFilterChip } from '@/components/ui/buttons/AppFilterChip';
import { AdminListState, AdminPageHeader } from '@/components/admin/AdminListLayout';
import { PainelColunas, PainelSecao, type PontoColuna } from '@/components/admin/overview/PainelGraficos';
import { PainelInfo } from '@/components/admin/overview/PainelInfo';
import { numero, percentual } from '@/components/admin/overview/painelFormat';
import { obterSaudeSistema, obterSerieSaude, type BlocoSaude, type FilaSaude, type JanelaSaude, type PainelSaude, type SerieSaude, type TipoEmailSaude, type TotaisSaude } from '@/services/saudeSistema';
import '@/components/admin/admin-overview.css';
import './saude-sistema.css';

/** Atualização automática; o useCachedQuery só busca com a aba visível e online. */
const ATUALIZACAO_MS = 60_000;
const DESCRICAO = 'Estado da API, do banco e do Redis, tempo de resposta e erros por rota, e-mails do dia, filas pendentes e jobs do agendador. Atualiza a cada 60 s enquanto esta aba estiver visível.';
const FUSO = 'America/Sao_Paulo';

const NOMES_BLOCO: Record<BlocoSaude, string> = { requisicoes: 'requisições', erros: 'erros recentes', emails: 'e-mails', filas: 'filas', jobs: 'jobs' };
const NOMES_EMAIL: Record<TipoEmailSaude, string> = {
  verificacao: 'Confirmação de e-mail', definir_senha: 'Definir senha', recuperar_senha: 'Recuperar senha', recuperar_mfa: 'Recuperar verificação em duas etapas',
  orientacao_acesso: 'Orientação de acesso', responsavel_confirmacao: 'Confirmação de responsável', responsavel_resumo: 'Resumo semanal aos responsáveis',
  relatorio_professor: 'Resumo semanal do professor', relatorio_escola: 'Relatório mensal da escola', outro: 'Outros',
};
const NOMES_JOB: Record<string, string> = { responsaveis: 'Responsáveis (confirmações e resumos)', 'relatorios-email': 'Relatórios por e-mail' };

const ms = (valor: number | null) => (valor === null ? '—' : `${numero(valor)} ms`);
const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: FUSO });
const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: FUSO });
const dataBr = (dia: string) => dia.split('-').reverse().join('/');

function duracao(segundos: number) {
  const d = Math.floor(segundos / 86_400);
  const h = Math.floor((segundos % 86_400) / 3600);
  const m = Math.floor((segundos % 3600) / 60);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${Math.max(1, m)} min`;
}

function Indisponivel({ bloco }: { bloco: BlocoSaude }) {
  return <p className="painel-nota is-alerta" role="status">Sem dados de {NOMES_BLOCO[bloco]} agora: o Redis ou o banco não responderam a tempo. Tente atualizar em instantes.</p>;
}

function Manchete({ p }: { p: PainelSaude }) {
  const { servico } = p;
  const fora = [servico.checks.database === 'falha' && 'banco de dados', servico.checks.redis === 'falha' && 'Redis'].filter(Boolean).join(' e ');
  return <div className="painel-manchete">
    <p className="painel-manchete-escopo">API · {servico.commit ? <>commit <code className="saude-mono">{servico.commit}</code></> : 'commit não informado'}</p>
    <p className="painel-manchete-frase">
      {fora ? <><strong className="saude-falha">Instável</strong> {fora} sem resposta</> : <><strong>Operando</strong> com banco de dados e Redis respondendo</>}
      <span className="painel-manchete-pct">no ar há {duracao(servico.uptimeSegundos)}</span>
    </p>
    <p className="painel-manchete-meta">Atualizado às {hora(p.geradoEm)} · iniciado em {dataHora(servico.iniciadoEm)} · horário de Brasília</p>
  </div>;
}

type Kpi = { chave: string; rotulo: string; valor: string; apoio: string; info?: 'saudeRequisicoes' | 'saudeLatencia'; alerta?: boolean };

function kpisDeRequisicoes(t: TotaisSaude | undefined): Kpi[] {
  if (!t) return [
    { chave: 'req', rotulo: 'Requisições em 24 h', info: 'saudeRequisicoes', valor: '—', apoio: 'sem dados agora' },
    { chave: 'p95', rotulo: 'Latência p95', info: 'saudeLatencia', valor: '—', apoio: 'sem dados agora' },
    { chave: '5xx', rotulo: 'Erros 5xx em 24 h', valor: '—', apoio: 'sem dados agora' },
  ];
  return [
    { chave: 'req', rotulo: 'Requisições em 24 h', info: 'saudeRequisicoes', valor: numero(t.requisicoes), apoio: `média de ${ms(t.mediaMs)}` },
    { chave: 'p95', rotulo: 'Latência p95', info: 'saudeLatencia', valor: ms(t.p95), apoio: `p50 ${ms(t.p50)} · p99 ${ms(t.p99)}` },
    { chave: '5xx', rotulo: 'Erros 5xx em 24 h', valor: numero(t.erros5xx), apoio: `${percentual(t.erros5xx, t.requisicoes)}% das requisições · ${numero(t.erros4xx)} respostas 4xx`, alerta: t.erros5xx > 0 },
  ];
}

function Indicadores({ p }: { p: PainelSaude }) {
  const { memoria, checks } = p.servico;
  const ok = (estado: 'ok' | 'falha') => (estado === 'ok' ? 'ok' : 'com falha');
  const kpis: Kpi[] = [
    ...kpisDeRequisicoes(p.requisicoes?.total),
    { chave: 'dep', rotulo: 'Banco e Redis', valor: p.servico.status === 'ok' ? 'OK' : 'Falha', apoio: `banco ${ok(checks.database)} · Redis ${ok(checks.redis)}`, alerta: p.servico.status !== 'ok' },
    { chave: 'mem', rotulo: 'Memória do processo', valor: `${numero(memoria.rssMb)} MB`, apoio: `heap ${numero(memoria.heapUsadoMb)} de ${numero(memoria.heapTotalMb)} MB` },
  ];
  return <dl className="painel-kpis">{kpis.map((k) => <div key={k.chave} className="painel-kpi">
    <dt>{k.rotulo}{k.info && <PainelInfo chave={k.info} rotulo={k.rotulo} />}</dt>
    <dd><strong className={k.alerta ? 'saude-falha' : undefined}>{k.valor}</strong><span className="painel-variacao">{k.apoio}</span></dd>
  </div>)}</dl>;
}

function pontosDaSerie(serie: SerieSaude): PontoColuna[] {
  const porMinuto = serie.janela === '1h';
  const passo = porMinuto ? 10 : 3;
  const ultimo = serie.pontos.length - 1;
  return serie.pontos.map((ponto, index) => {
    const ok = Math.max(0, ponto.requisicoes - ponto.erros4xx - ponto.erros5xx);
    const inicio = hora(ponto.inicio);
    return {
      chave: ponto.inicio,
      rotulo: (ultimo - index) % passo === 0 ? inicio : '',
      titulo: porMinuto ? `Minuto das ${inicio}` : `Hora das ${inicio}`,
      partes: [{ classe: 'is-ok', valor: ok }, { classe: 'is-4xx', valor: ponto.erros4xx }, { classe: 'is-5xx', valor: ponto.erros5xx }],
      dica: [
        { classe: 'is-ok', rotulo: 'Sucesso', valor: numero(ok) },
        { classe: 'is-4xx', rotulo: '4xx', valor: numero(ponto.erros4xx) },
        { classe: 'is-5xx', rotulo: '5xx', valor: numero(ponto.erros5xx) },
        { rotulo: 'p95', valor: ms(ponto.p95) },
      ],
    };
  });
}

type ConsultaSerie = { data: SerieSaude | null; error: string | null; refetch: () => void };

function Serie({ janela, onJanela, query }: { janela: JanelaSaude; onJanela: (janela: JanelaSaude) => void; query: ConsultaSerie }) {
  const serie = query.data;
  const max = Math.max(1, ...(serie?.pontos.map((p) => p.requisicoes) ?? []));
  const acao = <div className="painel-periodo" role="group" aria-label="Janela do gráfico">
    {(['1h', '24h'] as const).map((j) => <AppFilterChip key={j} selected={janela === j} onClick={() => onJanela(j)}>{j === '1h' ? 'Última hora' : 'Últimas 24 h'}</AppFilterChip>)}
  </div>;
  return <PainelSecao titulo="Requisições" info="saudeRequisicoes" acao={acao} texto={janela === '1h' ? 'Por minuto, na última hora. O minuto atual ainda está em andamento.' : 'Por hora, nas últimas 24 horas. A hora atual ainda está em andamento.'}>
    {!serie ? (query.error ? <AdminListState kind="error" onRetry={query.refetch}>Não foi possível carregar a série.</AdminListState> : <AdminListState kind="loading">Carregando a série...</AdminListState>)
      : serie.indisponivel ? <p className="painel-nota is-alerta" role="status">Sem dados da série agora: o Redis não respondeu a tempo.</p>
        : <>
          <PainelColunas className="saude-colunas" pontos={pontosDaSerie(serie)} max={max} densoAcima={24} legenda={[{ classe: 'is-ok', rotulo: 'Sucesso' }, { classe: 'is-4xx', rotulo: '4xx' }, { classe: 'is-5xx', rotulo: '5xx' }]} />
          {serie.pontos.every((p) => p.requisicoes === 0) && <p className="painel-nota">Nenhuma requisição registrada nesta janela. Com a API hibernada no Render, isso é esperado.</p>}
        </>}
  </PainelSecao>;
}

function Emails({ e }: { e: NonNullable<PainelSaude['emails']> }) {
  const { orcamento, responsaveis } = e;
  const livre = Math.max(0, orcamento.limite - orcamento.usados);
  const faixas = [
    { chave: 'transacional', rotulo: 'Transacionais', texto: 'Confirmações, senha, verificação em duas etapas e convites', valor: e.porCategoria.transacional },
    { chave: 'resumo', rotulo: 'Resumos e relatórios', texto: `Teto de ${numero(orcamento.tetoResumos)} no dia`, valor: e.porCategoria.resumo },
    { chave: 'livre', rotulo: 'Livre hoje', texto: `${numero(orcamento.reservaTransacional)} reservados só para transacionais`, valor: livre },
  ];
  return <PainelSecao titulo="E-mails de hoje" info="saudeEmails" texto={`${numero(orcamento.usados)} de ${numero(orcamento.limite)} do orçamento diário usados. Dia no horário de Brasília.`}>
    <div className="painel-faixa" aria-hidden="true">{faixas.map((f) => f.valor > 0 && <i key={f.chave} className={`is-${f.chave}`} style={{ flexGrow: f.valor }} />)}</div>
    <dl className="painel-faixa-lista">{faixas.map((f) => <div key={f.chave}>
      <dt><i className={`is-${f.chave}`} aria-hidden="true" />{f.rotulo}<small>{f.texto}</small></dt>
      <dd><strong>{numero(f.valor)}</strong><span>{percentual(f.valor, orcamento.limite)}%</span></dd>
    </div>)}</dl>
    <p className="painel-nota">Cota própria dos e-mails aos responsáveis: {numero(responsaveis.usados)} de {numero(responsaveis.limite)} hoje.</p>
    {e.porTipo.length === 0 ? <p className="painel-nota">Nenhum e-mail enviado hoje.</p> : <div className="painel-tabela-wrap"><table className="painel-tabela">
      <caption className="sr-only">E-mails de hoje por tipo</caption>
      <thead><tr><th scope="col">Tipo</th><th scope="col">Enviados</th><th scope="col">Falhas</th><th scope="col">Sem cota</th></tr></thead>
      <tbody>{e.porTipo.map((t) => <tr key={t.tipo}><th scope="row">{NOMES_EMAIL[t.tipo]}</th><td>{numero(t.enviados)}</td><td className={t.falhas ? 'saude-falha' : undefined}>{numero(t.falhas)}</td><td>{numero(t.semCota)}</td></tr>)}</tbody>
    </table></div>}
    {e.falhasRecentes.length > 0 && <p className="painel-nota is-alerta">Últimas falhas de envio: {e.falhasRecentes.slice(0, 5).map((f) => `${NOMES_EMAIL[f.tipo]} em ${dataHora(f.em)}`).join(' · ')}.</p>}
  </PainelSecao>;
}

const periodo = (fila: FilaSaude, texto: (p: string) => string) => (fila.periodo ? texto(fila.periodo) : 'Período ainda não liberado');

function Filas({ f }: { f: NonNullable<PainelSaude['filas']> }) {
  const itens = [
    { chave: 'confirmacoes', rotulo: 'Confirmações de responsáveis', texto: 'Na fila do agendador, ainda não enviadas', valor: f.confirmacoesResponsaveis },
    { chave: 'resumos', rotulo: 'Resumos aos responsáveis', texto: periodo(f.resumosResponsaveis, (p) => `Semana de ${dataBr(p)}`), valor: f.resumosResponsaveis.pendentes },
    { chave: 'professores', rotulo: 'Resumos dos professores', texto: periodo(f.relatoriosProfessores, (p) => `Semana de ${dataBr(p)}`), valor: f.relatoriosProfessores.pendentes },
    { chave: 'escolas', rotulo: 'Relatórios mensais das escolas', texto: periodo(f.relatoriosEscolas, (p) => `Mês ${p.slice(5, 7)}/${p.slice(0, 4)}`), valor: f.relatoriosEscolas.pendentes },
  ];
  return <PainelSecao titulo="Filas pendentes" texto="O que ainda vai sair nas próximas rodadas do agendador, dentro do orçamento de e-mails.">
    <dl className="painel-faixa-lista">{itens.map((i) => <div key={i.chave}>
      <dt>{i.rotulo}<small>{i.texto}</small></dt>
      <dd><strong>{numero(i.valor)}</strong></dd>
    </div>)}</dl>
  </PainelSecao>;
}

function Jobs({ j }: { j: NonNullable<PainelSaude['jobs']> }) {
  return <PainelSecao titulo="Jobs do agendador" texto={j.habilitado ? `Rodada a cada ${j.intervaloMinutos} min, com trava no Redis.${j.ultimaRodada ? ` Última rodada em ${dataHora(j.ultimaRodada)}.` : ''}` : 'Agendador desligado neste ambiente.'}>
    {j.jobs.length === 0 ? <p className="painel-nota">Nenhum job registrado.</p> : <div className="painel-tabela-wrap"><table className="painel-tabela">
      <caption className="sr-only">Jobs do agendador</caption>
      <thead><tr><th scope="col">Job</th><th scope="col">Última execução</th><th scope="col">Duração</th><th scope="col">Resultado</th></tr></thead>
      <tbody>{j.jobs.map((job) => <tr key={job.nome}>
        <th scope="row">{NOMES_JOB[job.nome] ?? job.nome}</th>
        <td>{job.ultimaExecucao ? dataHora(job.ultimaExecucao) : '—'}</td>
        <td>{ms(job.duracaoMs)}</td>
        <td className={job.ok === false ? 'saude-falha' : undefined}>{job.ok === null ? 'Ainda não rodou' : job.ok ? 'OK' : <>Falhou <small className="saude-mono">{job.erro}</small></>}</td>
      </tr>)}</tbody>
    </table></div>}
  </PainelSecao>;
}

function Rotas({ r }: { r: NonNullable<PainelSaude['requisicoes']> }) {
  return <PainelSecao titulo="Rotas nas últimas 24 h" info="saudeLatencia" texto="As rotas com mais requisições, pelo padrão da rota (sem ids, tokens ou parâmetros).">
    {r.rotas.length === 0 ? <p className="painel-nota">Nenhuma requisição registrada nas últimas 24 horas.</p> : <div className="painel-tabela-wrap"><table className="painel-tabela">
      <caption className="sr-only">Rotas nas últimas 24 horas</caption>
      <thead><tr><th scope="col">Rota</th><th scope="col">Requisições</th><th scope="col">4xx</th><th scope="col">5xx</th><th scope="col">p50</th><th scope="col">p95</th><th scope="col">p99</th></tr></thead>
      <tbody>{r.rotas.map((rota) => <tr key={rota.rota}>
        <th scope="row"><code className="saude-mono">{rota.rota}</code></th>
        <td>{numero(rota.requisicoes)}</td><td>{numero(rota.erros4xx)}</td>
        <td className={rota.erros5xx ? 'saude-falha' : undefined}>{numero(rota.erros5xx)}</td>
        <td>{ms(rota.p50)}</td><td>{ms(rota.p95)}</td><td>{ms(rota.p99)}</td>
      </tr>)}</tbody>
    </table></div>}
  </PainelSecao>;
}

function Erros({ e }: { e: NonNullable<PainelSaude['erros']> }) {
  return <PainelSecao titulo="Últimos erros 5xx" texto={`Até 50, do mais recente ao mais antigo, só com a rota, o tipo do erro e o request id.${e.sentry ? ' O link abre os eventos do mesmo request id no Sentry.' : ''}`}>
    {e.itens.length === 0 ? <p className="painel-nota">Nenhum erro 5xx registrado nos últimos 7 dias.</p> : <div className="painel-tabela-wrap"><table className="painel-tabela saude-erros">
      <caption className="sr-only">Últimos erros 5xx</caption>
      <thead><tr><th scope="col">Horário</th><th scope="col">Rota</th><th scope="col">Status</th><th scope="col">Erro</th><th scope="col">Request id</th></tr></thead>
      <tbody>{e.itens.map((erro, index) => <tr key={`${erro.em}:${erro.requestId ?? index}`}>
        <th scope="row">{dataHora(erro.em)}</th>
        <td><code className="saude-mono">{erro.rota}</code></td>
        <td className="saude-falha">{erro.status}</td>
        <td><code className="saude-mono">{erro.erro}</code></td>
        <td>{erro.requestId ? (erro.sentryUrl ? <a className="painel-link" href={erro.sentryUrl} target="_blank" rel="noopener noreferrer" title="Abrir no Sentry"><code className="saude-mono">{erro.requestId.slice(0, 8)}</code></a> : <code className="saude-mono" title={erro.requestId}>{erro.requestId.slice(0, 8)}</code>) : '—'}</td>
      </tr>)}</tbody>
    </table></div>}
  </PainelSecao>;
}

function Conteudo({ p, janela, onJanela, serie }: { p: PainelSaude; janela: JanelaSaude; onJanela: (janela: JanelaSaude) => void; serie: ConsultaSerie }) {
  return <>
    <Manchete p={p} />
    <Indicadores p={p} />
    <div className="painel-grade is-principal">
      <Serie janela={janela} onJanela={onJanela} query={serie} />
      {p.emails ? <Emails e={p.emails} /> : <PainelSecao titulo="E-mails de hoje"><Indisponivel bloco="emails" /></PainelSecao>}
    </div>
    <div className="painel-grade">
      {p.filas ? <Filas f={p.filas} /> : <PainelSecao titulo="Filas pendentes"><Indisponivel bloco="filas" /></PainelSecao>}
      {p.jobs ? <Jobs j={p.jobs} /> : <PainelSecao titulo="Jobs do agendador"><Indisponivel bloco="jobs" /></PainelSecao>}
    </div>
    {p.erros ? <Erros e={p.erros} /> : <PainelSecao titulo="Últimos erros 5xx"><Indisponivel bloco="erros" /></PainelSecao>}
    {p.requisicoes ? <Rotas r={p.requisicoes} /> : <PainelSecao titulo="Rotas nas últimas 24 h"><Indisponivel bloco="requisicoes" /></PainelSecao>}
    <p className="painel-nota">Métricas próprias da API, gravadas em lote no Redis (sem dados pessoais nem URLs). Com o serviço hibernado no Render, minutos sem tráfego aparecem vazios.</p>
  </>;
}

/** Saúde do sistema (A10): só para a plataforma; o backend também exige platform_admin. */
export function SaudeSistemaPage() {
  const [janela, setJanela] = useState<JanelaSaude>('1h');
  const painel = useCachedQuery('admin:platform:saude', obterSaudeSistema, { refetchInterval: ATUALIZACAO_MS, staleTime: 0 });
  const serie = useCachedQuery(`admin:platform:saude:serie:${janela}`, () => obterSerieSaude(janela), { refetchInterval: ATUALIZACAO_MS, staleTime: 0 });
  const p = painel.data;
  const atualizar = () => { painel.refetch(); serie.refetch(); };
  return <div className="admin-users-content painel saude-sistema">
    <AdminPageHeader title="Saúde do sistema" description={DESCRICAO} action={<AppButton variant="ghost" size="sm" onClick={atualizar} disabled={painel.loading}>Atualizar</AppButton>} />
    {painel.loading && !p ? <AdminListState kind="loading">Carregando a saúde do sistema...</AdminListState>
      : painel.error && !p ? <AdminListState kind="error" onRetry={painel.refetch}>Não foi possível carregar a saúde do sistema. Tente novamente.</AdminListState>
        : p && <Conteudo p={p} janela={janela} onJanela={setJanela} serie={serie} />}
  </div>;
}
