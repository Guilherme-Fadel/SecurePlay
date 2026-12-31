import { useState } from 'react';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppFilterChip } from '@/components/ui/buttons/AppFilterChip';
import { AdminListState, AdminPageHeader } from '@/components/admin/AdminListLayout';
import { PainelColunas, PainelSecao, type PontoColuna } from '@/components/admin/overview/PainelGraficos';
import { PainelInfo } from '@/components/admin/overview/PainelInfo';
import { numero, percentual } from '@/components/admin/overview/painelFormat';
import { obterSaudeSistema, obterSerieSaude, type BlocoSaude, type FilaSaude, type JanelaSaude, type PainelSaude, type SerieSaude, type TipoEmailSaude, type TotaisSaude } from '@/services/saudeSistema';
import { formatarTempo, FRASE_GERAL, LEGENDA_NIVEIS, NOME_NIVEL, pior, sinalAgendador, sinalDependencias, sinalEmails, sinalErrosCliente, sinalErrosRecentes, sinalErrosServidor, sinalJob, sinalMemoria, sinalRota, sinalTempoDaRota, sinalTempoGeral, rotasLentas, MINIMO_PARA_P95, type Nivel, type Sinal } from './saudeNiveis';
import '@/components/admin/admin-overview.css';
import './saude-sistema.css';

/** Atualização automática; o useCachedQuery só busca com a aba visível e online. */
const ATUALIZACAO_MS = 60_000;
const DESCRICAO = 'Cada indicador tem uma bolinha de cor: verde está bom, amarelo é para acompanhar, laranja precisa de cuidado e vermelho é urgente. Atualiza a cada 60 s enquanto esta aba estiver visível.';
const FUSO = 'America/Sao_Paulo';

const NOMES_BLOCO: Record<BlocoSaude, string> = { requisicoes: 'requisições', erros: 'erros recentes', emails: 'e-mails', filas: 'filas', jobs: 'envios automáticos' };
const NOMES_EMAIL: Record<TipoEmailSaude, string> = {
  verificacao: 'Confirmação de e-mail', definir_senha: 'Definir senha', recuperar_senha: 'Recuperar senha', recuperar_mfa: 'Recuperar verificação em duas etapas',
  orientacao_acesso: 'Orientação de acesso', responsavel_confirmacao: 'Confirmação de responsável', responsavel_resumo: 'Resumo semanal aos responsáveis',
  relatorio_professor: 'Resumo semanal do professor', relatorio_escola: 'Relatório mensal da escola', outro: 'Outros',
};
const NOMES_JOB: Record<string, string> = {
  responsaveis: 'Responsáveis (confirmações e resumos)', 'relatorios-email': 'Relatórios por e-mail', retencao: 'Limpeza de notificações antigas',
  'trial-fim': 'Fim do período de teste', 'convites-expirados': 'Convites vencidos', 'tarefas-prazo': 'Prazos das tarefas', 'desafio-semana': 'Desafio da semana',
};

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

/** Bolinha de cor + frase curta; o nome da faixa vai para leitor de tela e para a dica do mouse. */
function SinalTag({ sinal, compacto }: { sinal: Sinal; compacto?: boolean }) {
  return <span className={`saude-sinal is-${sinal.nivel}${compacto ? ' is-compacto' : ''}`} title={compacto ? `${NOME_NIVEL[sinal.nivel]}: ${sinal.frase}` : NOME_NIVEL[sinal.nivel]}>
    <i aria-hidden="true" /><span className="sr-only">{NOME_NIVEL[sinal.nivel]}: </span>{compacto ? <span className="sr-only">{sinal.frase}</span> : sinal.frase}
  </span>;
}

function pontosDeAtencao(p: PainelSaude): Array<{ rotulo: string; sinal: Sinal }> {
  const { servico } = p;
  const t = p.requisicoes?.total;
  return [
    { rotulo: 'Banco e Redis', sinal: sinalDependencias(servico.checks.database, servico.checks.redis, servico.latencia) },
    { rotulo: 'Tempo de resposta', sinal: p.requisicoes ? sinalTempoGeral(p.requisicoes.total, p.requisicoes.rotas) : { nivel: 'sem' as Nivel, frase: '' } },
    { rotulo: 'Falhas do sistema', sinal: t ? sinalErrosServidor(t.erros5xx, t.requisicoes) : { nivel: 'sem' as Nivel, frase: '' } },
    { rotulo: 'Memória', sinal: sinalMemoria(servico.memoria.rssMb) },
    { rotulo: 'E-mails', sinal: p.emails ? sinalEmails(p.emails.orcamento.usados, p.emails.orcamento.limite, p.emails.porTipo.reduce((n, e) => n + e.falhas, 0)) : { nivel: 'sem' as Nivel, frase: '' } },
    { rotulo: 'Envios automáticos', sinal: p.jobs ? sinalAgendador({ ...p.jobs, jobsOk: p.jobs.jobs.map((j) => j.ok) }) : { nivel: 'sem' as Nivel, frase: '' } },
  ];
}

function Manchete({ p }: { p: PainelSaude }) {
  const { servico } = p;
  const pontos = pontosDeAtencao(p);
  const geral = pior(...pontos.map((x) => x.sinal.nivel));
  const problemas = pontos.filter((x) => x.sinal.nivel !== 'bom' && x.sinal.nivel !== 'sem');
  return <div className="painel-manchete">
    <p className="painel-manchete-escopo">API · {servico.commit ? <>versão <code className="saude-mono">{servico.commit}</code></> : 'versão não informada'}</p>
    <p className="painel-manchete-frase saude-geral">
      <strong className={`saude-sinal is-${geral}`}><i aria-hidden="true" />{FRASE_GERAL[geral]}</strong>
      <span className="painel-manchete-pct">no ar há {duracao(servico.uptimeSegundos)}</span>
    </p>
    {problemas.length > 0
      ? <ul className="saude-pendencias" aria-label="O que pede atenção">{problemas.map((x) => <li key={x.rotulo}><SinalTag sinal={x.sinal} compacto /><strong>{x.rotulo}:</strong> {x.sinal.frase}</li>)}</ul>
      : <p className="painel-manchete-meta">Banco de dados, Redis, tempo de resposta, memória, e-mails e envios automáticos estão no verde.</p>}
    <p className="painel-manchete-meta">Atualizado às {hora(p.geradoEm)} · iniciado em {dataHora(servico.iniciadoEm)} · horário de Brasília</p>
  </div>;
}

function Legenda() {
  return <ul className="saude-legenda" aria-label="Como ler as cores">
    {LEGENDA_NIVEIS.map((l) => <li key={l.nivel}><span className={`saude-sinal is-${l.nivel}`}><i aria-hidden="true" /><strong>{NOME_NIVEL[l.nivel]}</strong></span> {l.texto}</li>)}
  </ul>;
}

type Kpi = { chave: string; rotulo: string; valor: string; apoio: string; info?: 'saudeRequisicoes' | 'saudeLatencia'; sinal?: Sinal };

const SEM_DADOS: Sinal = { nivel: 'sem', frase: 'Sem dados agora' };

/** "GET /notification/buscar" vira "/notification/buscar"; no máximo duas, para caber no cartão. */
function nomesDasLentas(rotas: Array<{ rota: string }>) {
  const nomes = rotas.slice(0, 2).map((r) => r.rota.replace(/^[A-Z]+ /, '')).join(' e ');
  return rotas.length > 2 ? `${nomes}, e mais ${rotas.length - 2}` : nomes;
}

function kpisDeRequisicoes(req: PainelSaude['requisicoes']): Kpi[] {
  if (!req) return [
    { chave: 'req', rotulo: 'Uso em 24 h', info: 'saudeRequisicoes', valor: '—', apoio: 'requisições à API', sinal: SEM_DADOS },
    { chave: 'tempo', rotulo: 'Tempo de resposta', info: 'saudeLatencia', valor: '—', apoio: 'quanto a plataforma demora para responder', sinal: SEM_DADOS },
    { chave: '5xx', rotulo: 'Falhas do sistema em 24 h', valor: '—', apoio: 'pedidos que deram erro por nossa causa', sinal: SEM_DADOS },
  ];
  const t: TotaisSaude = req.total;
  const lentas = rotasLentas(req.rotas);
  return [
    { chave: 'req', rotulo: 'Uso em 24 h', info: 'saudeRequisicoes', valor: numero(t.requisicoes), apoio: `requisições de quem usa · ${numero(t.erros4xx)} recusadas, como senha errada${t.robos ? `. Fora da conta: ${numero(t.robos)} de robôs` : ''}`, sinal: sinalErrosCliente(t.erros4xx, t.requisicoes) },
    { chave: 'tempo', rotulo: 'Tempo de resposta', info: 'saudeLatencia', valor: formatarTempo(t.p50), apoio: `é o tempo comum${t.requisicoes >= MINIMO_PARA_P95 ? ` · 1 em cada 20 respostas passa de ${formatarTempo(t.p95)}` : ''}${lentas.length ? `. Para acompanhar: ${nomesDasLentas(lentas)}` : ''}`, sinal: sinalTempoGeral(t, req.rotas) },
    { chave: '5xx', rotulo: 'Falhas do sistema em 24 h', valor: numero(t.erros5xx), apoio: `erros nossos · ${percentual(t.erros5xx, t.requisicoes)}% das requisições`, sinal: sinalErrosServidor(t.erros5xx, t.requisicoes) },
  ];
}

function Indicadores({ p }: { p: PainelSaude }) {
  const { memoria, checks, latencia, cpuSeguradaPct } = p.servico;
  const kpis: Kpi[] = [
    ...kpisDeRequisicoes(p.requisicoes),
    { chave: 'dep', rotulo: 'Banco e Redis', valor: p.servico.status === 'ok' ? 'OK' : 'Falha', apoio: latencia ? `demora para responder: banco ${ms(latencia.database)} · Redis ${ms(latencia.redis)}` : 'onde ficam os dados e as sessões', sinal: sinalDependencias(checks.database, checks.redis, latencia) },
    { chave: 'mem', rotulo: 'Memória do servidor', valor: `${numero(memoria.rssMb)} MB`, apoio: `de 512 MB do plano${typeof cpuSeguradaPct === 'number' ? ` · processador no limite em ${numero(cpuSeguradaPct)}% do tempo de uso` : ''}`, sinal: sinalMemoria(memoria.rssMb) },
  ];
  return <dl className="painel-kpis saude-kpis">{kpis.map((k) => <div key={k.chave} className={`painel-kpi${k.sinal ? ` is-${k.sinal.nivel}` : ''}`}>
    <dt>{k.rotulo}{k.info && <PainelInfo chave={k.info} rotulo={k.rotulo} />}</dt>
    <dd><strong>{k.valor}</strong>{k.sinal && <SinalTag sinal={k.sinal} />}<span className="painel-variacao">{k.apoio}</span></dd>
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
        { classe: 'is-4xx', rotulo: 'Recusadas', valor: numero(ponto.erros4xx) },
        { classe: 'is-5xx', rotulo: 'Falhas do sistema', valor: numero(ponto.erros5xx) },
        { rotulo: 'Tempo comum', valor: formatarTempo(ponto.p50) },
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
          <PainelColunas className="saude-colunas" pontos={pontosDaSerie(serie)} max={max} densoAcima={24} legenda={[{ classe: 'is-ok', rotulo: 'Sucesso' }, { classe: 'is-4xx', rotulo: 'Recusadas' }, { classe: 'is-5xx', rotulo: 'Falhas do sistema' }]} />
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
  const falhas = e.porTipo.reduce((n, t) => n + t.falhas, 0);
  return <PainelSecao titulo="E-mails de hoje" info="saudeEmails" acao={<SinalTag sinal={sinalEmails(orcamento.usados, orcamento.limite, falhas)} />} texto={`${numero(orcamento.usados)} de ${numero(orcamento.limite)} do orçamento diário usados. Dia no horário de Brasília.`}>
    <div className="painel-faixa" aria-hidden="true">{faixas.map((f) => f.valor > 0 && <i key={f.chave} className={`is-${f.chave}`} style={{ flexGrow: f.valor }} />)}</div>
    <dl className="painel-faixa-lista">{faixas.map((f) => <div key={f.chave}>
      <dt><i className={`is-${f.chave}`} aria-hidden="true" />{f.rotulo}<small>{f.texto}</small></dt>
      <dd><strong>{numero(f.valor)}</strong><span>{percentual(f.valor, orcamento.limite)}%</span></dd>
    </div>)}</dl>
    <p className="painel-nota">Cota própria dos e-mails aos responsáveis: {numero(responsaveis.usados)} de {numero(responsaveis.limite)} hoje.</p>
    {e.porTipo.length === 0 ? <p className="painel-nota">Nenhum e-mail enviado hoje.</p> : <div className="painel-tabela-wrap"><table className="painel-tabela">
      <caption className="sr-only">E-mails de hoje por tipo</caption>
      <thead><tr><th scope="col">Tipo</th><th scope="col">Enviados</th><th scope="col">Falhas</th><th scope="col">Sem cota</th></tr></thead>
      <tbody>{e.porTipo.map((t) => <tr key={t.tipo}><th scope="row">{NOMES_EMAIL[t.tipo]}</th><td>{numero(t.enviados)}</td><td className={t.falhas ? 'saude-falha' : undefined}>{t.falhas > 0 && <SinalTag sinal={{ nivel: 'alerta', frase: 'Falhas de envio' }} compacto />}{numero(t.falhas)}</td><td>{numero(t.semCota)}</td></tr>)}</tbody>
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
  return <PainelSecao titulo="Filas pendentes" texto="O que ainda vai sair nas próximas rodadas do agendador, dentro do orçamento de e-mails. Ter itens aqui é normal: eles saem aos poucos.">
    <dl className="painel-faixa-lista">{itens.map((i) => <div key={i.chave}>
      <dt>{i.rotulo}<small>{i.texto}</small></dt>
      <dd><strong>{numero(i.valor)}</strong></dd>
    </div>)}</dl>
  </PainelSecao>;
}

function Jobs({ j }: { j: NonNullable<PainelSaude['jobs']> }) {
  return <PainelSecao titulo="Envios automáticos" acao={<SinalTag sinal={sinalAgendador({ ...j, jobsOk: j.jobs.map((job) => job.ok) })} />} texto={j.habilitado ? `Tarefas do agendador (jobs), que rodam a cada ${j.intervaloMinutos} min.${j.ultimaRodada ? ` Última rodada em ${dataHora(j.ultimaRodada)}.` : ''}` : 'Agendador desligado neste ambiente.'}>
    {j.jobs.length === 0 ? <p className="painel-nota">Nenhum job registrado.</p> : <div className="painel-tabela-wrap"><table className="painel-tabela saude-jobs">
      <caption className="sr-only">Envios automáticos</caption>
      <thead><tr><th scope="col">Situação</th><th scope="col">Tarefa</th><th scope="col">Última execução</th><th scope="col">Duração</th></tr></thead>
      <tbody>{j.jobs.map((job) => <tr key={job.nome}>
        <td><SinalTag sinal={sinalJob(job.ok)} />{job.ok === false && job.erro && <small className="saude-mono">{job.erro}</small>}</td>
        <th scope="row">{NOMES_JOB[job.nome] ?? job.nome}</th>
        <td>{job.ultimaExecucao ? dataHora(job.ultimaExecucao) : '—'}</td>
        <td>{formatarTempo(job.duracaoMs)}</td>
      </tr>)}</tbody>
    </table></div>}
  </PainelSecao>;
}

function Rotas({ r }: { r: NonNullable<PainelSaude['requisicoes']> }) {
  // As que pedem algo vêm primeiro; o resto segue na ordem de uso.
  const peso = { critico: 0, alerta: 1, atencao: 2, bom: 3, sem: 3 };
  const rotas = [...r.rotas].sort((a, b) => peso[sinalRota(a).nivel] - peso[sinalRota(b).nivel]);
  const sinais = rotas.map((rota) => sinalRota(rota));
  const acompanhar = sinais.filter((x) => x.nivel !== 'bom' && x.nivel !== 'sem').length;
  const resumo: Sinal = acompanhar > 0 ? { nivel: pior(...sinais.map((x) => x.nivel)), frase: `${acompanhar} de ${rotas.length} rotas para acompanhar` }
    : rotas.length ? { nivel: 'bom', frase: 'Nenhuma rota lenta ou com falhas' } : { nivel: 'sem', frase: 'Sem uso' };
  return <PainelSecao titulo="Rotas nas últimas 24 h" info="saudeLatencia" acao={<SinalTag sinal={resumo} />} texto={'Cada rota é uma parte da API (login, jogos, aulas...). Tempo comum é o que se espera na maioria das vezes. Demoradas mostra o tempo que só 1 em cada 20 respostas ultrapassa. A cor segue o tempo comum e as falhas do sistema; com menos de 5 requisições, a rota fica sem avaliação. Recusadas, como senha errada ou sessão expirada, são normais e não mudam a cor.'}>
    {r.rotas.length === 0 ? <p className="painel-nota">Nenhuma requisição registrada nas últimas 24 horas.</p> : <div className="painel-tabela-wrap"><table className="painel-tabela saude-rotas">
      <caption className="sr-only">Rotas nas últimas 24 horas</caption>
      <thead><tr><th scope="col">Situação</th><th scope="col">Rota</th><th scope="col">Requisições</th><th scope="col">Recusadas</th><th scope="col">Falhas</th><th scope="col">Tempo comum</th><th scope="col">Demoradas</th></tr></thead>
      <tbody>{rotas.map((rota, index) => {
        const lat = sinalTempoDaRota(rota);
        const temP95 = rota.requisicoes >= MINIMO_PARA_P95;
        const err = sinalErrosServidor(rota.erros5xx, rota.requisicoes);
        return <tr key={rota.rota} className={`is-${sinais[index].nivel}`}>
          <td><SinalTag sinal={sinais[index]} /></td>
          <th scope="row"><code className="saude-mono">{rota.rota}</code></th>
          <td>{numero(rota.requisicoes)}</td><td>{numero(rota.erros4xx)}</td>
          <td className={rota.erros5xx ? 'saude-falha' : undefined}><SinalTag sinal={err} compacto />{numero(rota.erros5xx)}</td>
          <td>{!temP95 && <SinalTag sinal={lat} compacto />}{formatarTempo(rota.p50)}</td>
          <td>{temP95 ? <><SinalTag sinal={lat} compacto />{formatarTempo(rota.p95)}</> : <span title="Precisa de pelo menos 20 requisições">pouco uso</span>}</td>
        </tr>;
      })}</tbody>
    </table></div>}
  </PainelSecao>;
}

function Erros({ e }: { e: NonNullable<PainelSaude['erros']> }) {
  return <PainelSecao titulo="Últimas falhas do sistema" acao={<SinalTag sinal={sinalErrosRecentes(e.itens.map((x) => x.em))} />} texto={`Até 50, do mais recente ao mais antigo, só com a rota, o tipo do erro e o request id.${e.sentry ? ' O link abre os eventos do mesmo request id no Sentry.' : ''}`}>
    {e.itens.length === 0 ? <p className="painel-nota">Nenhuma falha registrada nos últimos 7 dias.</p> : <div className="painel-tabela-wrap"><table className="painel-tabela saude-erros">
      <caption className="sr-only">Últimas falhas do sistema</caption>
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
    <Legenda />
    <Indicadores p={p} />
    <div className="painel-grade is-principal">
      <Serie janela={janela} onJanela={onJanela} query={serie} />
      {p.emails ? <Emails e={p.emails} /> : <PainelSecao titulo="E-mails de hoje"><Indisponivel bloco="emails" /></PainelSecao>}
    </div>
    <div className="painel-grade">
      {p.filas ? <Filas f={p.filas} /> : <PainelSecao titulo="Filas pendentes"><Indisponivel bloco="filas" /></PainelSecao>}
      {p.jobs ? <Jobs j={p.jobs} /> : <PainelSecao titulo="Envios automáticos"><Indisponivel bloco="jobs" /></PainelSecao>}
    </div>
    {p.erros ? <Erros e={p.erros} /> : <PainelSecao titulo="Últimas falhas do sistema"><Indisponivel bloco="erros" /></PainelSecao>}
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
