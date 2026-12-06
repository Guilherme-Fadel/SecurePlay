import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppFilterChip } from '@/components/ui/buttons/AppFilterChip';
import { AdminListState, AdminPageHeader } from '@/components/admin/AdminListLayout';
import { PainelSecao } from '@/components/admin/overview/PainelGraficos';
import { PainelInfo } from '@/components/admin/overview/PainelInfo';
import { numero } from '@/components/admin/overview/painelFormat';
import { imprimirTrecho } from '@/components/admin/turmas/turmaUi';
import {
  baixarPlanilhaInstituicao,
  obterRelatorioInstituicao,
  type IndicadoresDoRelatorio,
  type MesesDoRelatorio,
  type RelatorioInstituicao,
} from '@/services/relatorioInstituicao';
import '@/components/admin/admin-overview.css';
import './relatorio-escola.css';

const PERIODOS: MesesDoRelatorio[] = [3, 6, 12];
const NOMES_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const DESCRICAO = 'Evolução mês a mês, comparação entre as turmas ativas e engajamento dos alunos. Só números agregados da escola e das turmas, sem dados individuais de alunos.';

/** `2026-07` → `jul/26`; `mesLongo` → `julho de 2026`, sem deslocar pelo fuso. */
const mesCurto = (mes: string) => `${NOMES_MES[Number(mes.slice(5, 7)) - 1]}/${mes.slice(2, 4)}`;
const mesLongo = (mes: string) => new Date(`${mes}-15T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dataBr = (dia: string) => dia.split('-').reverse().join('/');
const acerto = (valor: number | null) => (valor === null ? '—' : `${valor}%`);

type Ponto = { chave: string; rotulo: string; titulo: string; partes: Array<{ classe: string; valor: number }>; dica: Array<{ classe?: string; rotulo: string; valor: string }> };

/** Colunas por mês no mesmo desenho da "Atividade por dia" da Visão geral, com detalhe ao passar o mouse ou focar. */
function ColunasMensais({ pontos, max, legenda }: { pontos: Ponto[]; max: number; legenda: Array<{ classe: string; rotulo: string }> }) {
  const [ativo, setAtivo] = useState<number | null>(null);
  const foco = ativo === null ? null : pontos[ativo];
  return <>
    <ul className="painel-legenda" aria-label="Legenda">{legenda.map((l) => <li key={l.classe}><i className={l.classe} aria-hidden="true" />{l.rotulo}</li>)}</ul>
    <div className={`painel-colunas relatorio-escola-colunas${pontos.length > 6 ? ' is-denso' : ''}`} onMouseLeave={() => setAtivo(null)}>
      {pontos.map((p, index) => <div key={p.chave} className={`painel-coluna${ativo === index ? ' is-ativo' : ''}`} tabIndex={0} role="img"
        aria-label={`${p.titulo}: ${p.dica.map((d) => `${d.rotulo} ${d.valor}`).join(', ')}`}
        onMouseEnter={() => setAtivo(index)} onFocus={() => setAtivo(index)} onBlur={() => setAtivo(null)}>
        <div className="painel-coluna-pilha">
          {p.partes.map((parte) => parte.valor > 0 && <i key={parte.classe} className={parte.classe} style={{ height: `${(parte.valor / Math.max(1, max)) * 100}%` }} />)}
        </div>
        <small aria-hidden="true">{p.rotulo}</small>
      </div>)}
      {foco && ativo !== null && <div className="painel-dica" role="status" style={{ '--x': `${((ativo + 0.5) / pontos.length) * 100}%` } as CSSProperties}>
        <strong>{foco.titulo}</strong>
        {foco.dica.map((d) => <span key={d.rotulo}>{d.classe && <i className={d.classe} aria-hidden="true" />}{d.rotulo}<b>{d.valor}</b></span>)}
      </div>}
    </div>
  </>;
}

function Participacao({ r }: { r: RelatorioInstituicao }) {
  const pontos: Ponto[] = r.porMes.map((m) => ({
    chave: m.mes, rotulo: mesCurto(m.mes), titulo: mesLongo(m.mes),
    partes: [{ classe: 'is-engajamento', valor: m.engajamento }],
    dica: [{ classe: 'is-engajamento', rotulo: 'Engajamento', valor: `${m.engajamento}%` }, { rotulo: 'Alunos ativos', valor: numero(m.alunosAtivos) }, { rotulo: 'Cadastrados', valor: numero(m.alunosCadastrados) }],
  }));
  return <PainelSecao titulo="Participação por mês" info="relatorioParticipacao" texto="Alunos com alguma atividade no mês ÷ alunos cadastrados até o fim do mês. O mês atual ainda está em andamento.">
    <ColunasMensais pontos={pontos} max={100} legenda={[{ classe: 'is-engajamento', rotulo: 'Engajamento (%)' }]} />
  </PainelSecao>;
}

function Atividades({ r }: { r: RelatorioInstituicao }) {
  const max = Math.max(1, ...r.porMes.map((m) => m.aulas + m.partidas));
  const pontos: Ponto[] = r.porMes.map((m) => ({
    chave: m.mes, rotulo: mesCurto(m.mes), titulo: mesLongo(m.mes),
    partes: [{ classe: 'is-aulas', valor: m.aulas }, { classe: 'is-jogos', valor: m.partidas }],
    dica: [{ classe: 'is-aulas', rotulo: 'Aulas', valor: numero(m.aulas) }, { classe: 'is-jogos', rotulo: 'Partidas', valor: numero(m.partidas) }, { rotulo: 'Módulos concluídos', valor: numero(m.modulos) }],
  }));
  return <PainelSecao titulo="Aulas e jogos por mês" info="relatorioAtividades" texto="Aulas concluídas e partidas de jogos concluídas, pelo mês da conclusão no horário de Brasília.">
    <ColunasMensais pontos={pontos} max={max} legenda={[{ classe: 'is-aulas', rotulo: 'Aulas' }, { classe: 'is-jogos', rotulo: 'Partidas de jogos' }]} />
    {r.porMes.every((m) => m.aulas + m.partidas === 0) && <p className="painel-nota">Nenhuma aula ou partida concluída neste período.</p>}
  </PainelSecao>;
}

/** Régua de 100% com a lista embaixo, como "Engajamento dos alunos" da Visão geral. */
function Distribuicao({ faixas, vazio }: { faixas: Array<{ chave: string; rotulo: string; texto: string; valor: number }>; vazio: string }) {
  const total = faixas.reduce((soma, f) => soma + f.valor, 0);
  if (total === 0) return <p className="painel-nota">{vazio}</p>;
  return <>
    <div className="painel-faixa" aria-hidden="true">{faixas.map((f) => f.valor > 0 && <i key={f.chave} className={`is-${f.chave}`} style={{ flexGrow: f.valor }} />)}</div>
    <dl className="painel-faixa-lista">{faixas.map((f) => <div key={f.chave}>
      <dt><i className={`is-${f.chave}`} aria-hidden="true" />{f.rotulo}<small>{f.texto}</small></dt>
      <dd><strong>{numero(f.valor)}</strong><span>{Math.round((f.valor / total) * 100)}%</span></dd>
    </div>)}</dl>
  </>;
}

function Tarefas({ i }: { i: IndicadoresDoRelatorio }) {
  return <PainelSecao titulo="Tarefas com prazo" info="relatorioTarefas" texto="Tarefas das turmas com prazo vencido no período; cada aluno conta uma vez por tarefa.">
    <Distribuicao vazio="Nenhuma tarefa com prazo vencido neste período." faixas={[
      { chave: 'no-prazo', rotulo: 'Feitas no prazo', texto: 'Concluídas até o prazo', valor: i.tarefas.noPrazo },
      { chave: 'atraso', rotulo: 'Feitas com atraso', texto: 'Concluídas depois do prazo', valor: i.tarefas.atrasadas },
      { chave: 'pendente', rotulo: 'Pendentes', texto: 'Ainda não feitas', valor: i.tarefas.pendentes },
    ]} />
  </PainelSecao>;
}

function Desafios({ i }: { i: IndicadoresDoRelatorio }) {
  return <PainelSecao titulo="Desafios da semana" info="relatorioDesafios" texto="Desafios encerrados das turmas, pela semana em que aconteceram.">
    <Distribuicao vazio="Nenhum desafio da semana encerrado neste período." faixas={[
      { chave: 'batido', rotulo: 'Batidos', texto: 'A turma chegou à meta até domingo', valor: i.desafios.batidos },
      { chave: 'nao-batido', rotulo: 'Não batidos', texto: 'A semana terminou antes da meta', valor: i.desafios.naoBatidos },
    ]} />
  </PainelSecao>;
}

const Engajamento = ({ i }: { i: IndicadoresDoRelatorio }) => <span className="painel-razao"><b>{i.engajamento}%</b><span className="painel-mini" aria-hidden="true"><i style={{ width: `${i.engajamento}%` }} /></span><small>{numero(i.alunosAtivos)}</small></span>;

/** Colunas comuns às tabelas de turmas e de meses (depois da primeira coluna). */
function Cabecalho({ primeira }: { primeira: string }) {
  return <thead>
    <tr>
      <th scope="col" rowSpan={2}>{primeira}</th><th scope="col" rowSpan={2}>Alunos</th><th scope="col" rowSpan={2}>Engajamento</th>
      <th scope="col" rowSpan={2}>Aulas</th><th scope="col" rowSpan={2}>Módulos</th><th scope="col" rowSpan={2}>Certificados</th>
      <th scope="col" rowSpan={2}>Partidas</th><th scope="col" rowSpan={2}>XP médio</th><th scope="col" rowSpan={2}>Acerto nos quizzes</th>
      <th scope="colgroup" colSpan={3} className="relatorio-escola-grupo">Tarefas</th><th scope="colgroup" colSpan={2} className="relatorio-escola-grupo">Desafios</th>
    </tr>
    <tr><th scope="col">No prazo</th><th scope="col">Com atraso</th><th scope="col">Pendentes</th><th scope="col">Batidos</th><th scope="col">Não batidos</th></tr>
  </thead>;
}

function Celulas({ i }: { i: IndicadoresDoRelatorio }) {
  return <>
    <td>{numero(i.alunosCadastrados)}</td><td><Engajamento i={i} /></td>
    <td>{numero(i.aulas)}</td><td>{numero(i.modulos)}</td><td>{numero(i.certificados)}</td><td>{numero(i.partidas)}</td>
    <td>{numero(i.xpMedio)}</td><td>{acerto(i.acertoQuiz)}</td>
    <td>{numero(i.tarefas.noPrazo)}</td><td>{numero(i.tarefas.atrasadas)}</td><td>{numero(i.tarefas.pendentes)}</td>
    <td>{numero(i.desafios.batidos)}</td><td>{numero(i.desafios.naoBatidos)}</td>
  </>;
}

function Turmas({ r, base }: { r: RelatorioInstituicao; base: string }) {
  return <PainelSecao titulo="Comparação entre turmas" info="relatorioTurmas" texto={`Turmas ativas, com os números dos últimos ${r.meses} meses. Engajamento: alunos da turma com alguma atividade no período.`} acao={<Link className="painel-link" to={`${base}/turmas`}>Ver turmas</Link>}>
    {r.turmas.length === 0 ? <p className="painel-nota">Nenhuma turma ativa. Crie turmas para comparar a participação por grupo.</p> : <div className="painel-tabela-wrap"><table className="painel-tabela relatorio-escola-tabela">
      <caption className="sr-only">Comparação entre turmas</caption>
      <Cabecalho primeira="Turma" />
      <tbody>{r.turmas.map((t) => <tr key={t.id}>
        <th scope="row"><Link to={`${base}/turmas/${t.id}/painel`}>{t.nome}</Link><small>{t.anoLetivo}</small></th>
        <Celulas i={t} />
      </tr>)}</tbody>
    </table></div>}
    {r.alunosSemTurma > 0 && <p className="painel-nota is-alerta">{numero(r.alunosSemTurma)} {r.alunosSemTurma === 1 ? 'aluno ainda não está' : 'alunos ainda não estão'} em nenhuma turma; {r.alunosSemTurma === 1 ? 'ele entra' : 'eles entram'} só nos números da escola.</p>}
  </PainelSecao>;
}

function MesAMes({ r }: { r: RelatorioInstituicao }) {
  return <PainelSecao titulo="Mês a mês" texto="Os mesmos indicadores por mês. Alunos: cadastrados até o fim do mês. A última linha soma o período; nela, ativos são alunos distintos.">
    <div className="painel-tabela-wrap"><table className="painel-tabela relatorio-escola-tabela">
      <caption className="sr-only">Indicadores por mês</caption>
      <Cabecalho primeira="Mês" />
      <tbody>{r.porMes.map((m) => <tr key={m.mes}><th scope="row">{mesLongo(m.mes)}</th><Celulas i={m} /></tr>)}</tbody>
      <tfoot><tr><th scope="row">Período todo</th><Celulas i={r.resumo} /></tr></tfoot>
    </table></div>
  </PainelSecao>;
}

const KPIS: Array<{ chave: string; rotulo: string; valor: (i: IndicadoresDoRelatorio) => string; apoio: (i: IndicadoresDoRelatorio) => string }> = [
  { chave: 'aulas', rotulo: 'Aulas concluídas', valor: (i) => numero(i.aulas), apoio: () => 'no período' },
  { chave: 'modulos', rotulo: 'Módulos concluídos', valor: (i) => numero(i.modulos), apoio: (i) => `${numero(i.certificados)} ${i.certificados === 1 ? 'certificado emitido' : 'certificados emitidos'}` },
  { chave: 'partidas', rotulo: 'Partidas de jogos', valor: (i) => numero(i.partidas), apoio: () => 'concluídas no período' },
  { chave: 'xp', rotulo: 'XP médio por aluno ativo', valor: (i) => numero(i.xpMedio), apoio: (i) => `${numero(i.xp)} XP no total` },
  { chave: 'quiz', rotulo: 'Acerto nos quizzes', valor: (i) => acerto(i.acertoQuiz), apoio: (i) => `${numero(i.quizzes)} ${i.quizzes === 1 ? 'quiz feito' : 'quizzes feitos'}` },
];

function Conteudo({ r, base }: { r: RelatorioInstituicao; base: string }) {
  const { resumo } = r;
  const gerado = new Date(r.geradoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
  return <>
    <p className="relatorio-escola-impressao">Relatório da escola · {r.empresa.nome} · {dataBr(r.inicio)} a {dataBr(r.fim)} · gerado em {gerado} (horário de Brasília)</p>
    <div className="painel-manchete">
      <p className="painel-manchete-escopo">{r.empresa.nome}</p>
      <p className="painel-manchete-frase">
        <strong>{numero(resumo.alunosAtivos)}</strong> de {numero(resumo.alunosCadastrados)} {resumo.alunosCadastrados === 1 ? 'aluno participou' : 'alunos participaram'} nos últimos {r.meses} meses
        <span className="painel-manchete-pct">{resumo.engajamento}% de engajamento</span><PainelInfo chave="relatorioParticipacao" rotulo="Engajamento" />
      </p>
      <p className="painel-manchete-meta">De {dataBr(r.inicio)} a {dataBr(r.fim)} · horário de Brasília · sem dados individuais de alunos</p>
    </div>
    <dl className="painel-kpis">{KPIS.map((k) => <div key={k.chave} className="painel-kpi">
      <dt>{k.rotulo}</dt>
      <dd><strong>{k.valor(resumo)}</strong><span className="painel-variacao">{k.apoio(resumo)}</span></dd>
    </div>)}</dl>
    <div className="painel-grade"><Participacao r={r} /><Atividades r={r} /></div>
    <div className="painel-grade"><Tarefas i={resumo} /><Desafios i={resumo} /></div>
    <Turmas r={r} base={base} />
    <MesAMes r={r} />
    <p className="painel-nota">Ativo é o aluno com ao menos uma aula, missão, quiz, módulo ou partida no mês (o bônus de sequência não conta sozinho). Os números de cada turma usam a turma atual do aluno. Alunos com acesso desativado ficam fora das contas.</p>
  </>;
}

function Estado({ habilitado, r, loading, erro, onRetry, base }: { habilitado: boolean; r: RelatorioInstituicao | null | undefined; loading: boolean; erro: boolean; onRetry: () => void; base: string }) {
  if (!habilitado) return <AdminListState kind="empty">Escolha uma escola no filtro para ver o relatório.</AdminListState>;
  if (r) return <Conteudo r={r} base={base} />;
  if (erro && !loading) return <AdminListState kind="error" onRetry={onRetry}>Não foi possível carregar o relatório. Tente novamente.</AdminListState>;
  return <AdminListState kind="loading">Carregando o relatório...</AdminListState>;
}

/**
 * Relatório da escola (R5): direção da escola (sem `empresaId`) ou plataforma com a escola escolhida.
 * Imprime só o relatório ("Salvar como PDF" do navegador gera o arquivo) e baixa a planilha do servidor.
 */
export function RelatorioEscolaPage({ empresaId, filtroEmpresa, plataforma = false }: { empresaId?: number; filtroEmpresa?: ReactNode; plataforma?: boolean }) {
  const [meses, setMeses] = useState<MesesDoRelatorio>(6);
  const [baixando, setBaixando] = useState(false);
  const [erroPlanilha, setErroPlanilha] = useState(false);
  const habilitado = !plataforma || Boolean(empresaId);
  const query = useCachedQuery(adminQueryKey('school-report', empresaId, { meses }), () => obterRelatorioInstituicao(meses, empresaId), { enabled: habilitado });
  const r = habilitado ? query.data : null;
  const base = plataforma && empresaId ? `/admin/empresas/${empresaId}` : '/admin';
  const baixar = async () => {
    setBaixando(true);
    setErroPlanilha(false);
    try { await baixarPlanilhaInstituicao(meses, empresaId); } catch { setErroPlanilha(true); } finally { setBaixando(false); }
  };

  const acoes = <>
    {filtroEmpresa}
    <div className="painel-periodo" role="group" aria-label="Período">
      {PERIODOS.map((m) => <AppFilterChip key={m} selected={meses === m} onClick={() => setMeses(m)}>{m} meses</AppFilterChip>)}
    </div>
    <AppButton variant="ghost" size="control" disabled={!r} onClick={() => imprimirTrecho('imprimindo-relatorio')}>Imprimir ou salvar PDF</AppButton>
    <AppButton variant="secondary" size="control" disabled={!r || baixando} onClick={() => void baixar()}>{baixando ? 'Gerando…' : 'Baixar planilha'}</AppButton>
  </>;

  return <div className="admin-users-content painel relatorio-escola">
    <AdminPageHeader title="Relatório da escola" description={DESCRICAO} action={acoes} />
    {erroPlanilha && <p className="painel-nota is-alerta" role="alert">Não foi possível gerar a planilha. Tente novamente.</p>}
    <Estado habilitado={habilitado} r={r} loading={query.loading} erro={Boolean(query.error)} onRetry={query.refetch} base={base} />
  </div>;
}
