import { useState, type ReactNode } from 'react';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppFilterChip } from '@/components/ui/buttons/AppFilterChip';
import { AdminListState, AdminPageHeader } from '@/components/admin/AdminListLayout';
import { obterResumoAdministrativo, type ResumoAdministrativo } from '@/services/convites';
import { obterPainelAdministrativo, type PainelAdministrativo, type PainelPeriodo } from '@/services/adminPainel';
import { PainelAtividade, PainelEngajamento, PainelModulos } from './overview/PainelGraficos';
import { PainelAcompanhar, PainelDestaques, PainelInstituicoes, PainelJogos, PainelPendencias, PainelTurmas } from './overview/PainelListas';
import { numero, percentual, variacao } from './overview/painelFormat';
import { PainelInfo } from './overview/PainelInfo';
import './admin-overview.css';

interface AdminOverviewTabProps { title?: string; headerActions?: ReactNode; empresaId?: number; platform?: boolean; empresaNome?: string }

const KPIS = [
  { chave: 'alunosAtivos', rotulo: 'Alunos ativos' },
  { chave: 'aulas', rotulo: 'Aulas concluídas' },
  { chave: 'missoes', rotulo: 'Missões diárias' },
  { chave: 'partidas', rotulo: 'Partidas de jogos' },
  { chave: 'xp', rotulo: 'XP conquistado' },
] as const;

function Indicadores({ painel }: { painel: PainelAdministrativo }) {
  return <dl className="painel-kpis">{KPIS.map(({ chave, rotulo }) => {
    const v = variacao(painel.kpis[chave], painel.dias);
    return <div key={chave} className="painel-kpi">
      <dt>{rotulo}<PainelInfo chave={chave} rotulo={rotulo} /></dt>
      <dd><strong>{numero(painel.kpis[chave].atual)}</strong><span className={`painel-variacao is-${v.sentido}`}>{v.texto}</span></dd>
    </div>;
  })}</dl>;
}

function Manchete({ painel, nome, instituicoes }: { painel: PainelAdministrativo; nome?: string; instituicoes?: number }) {
  const ativos = painel.kpis.alunosAtivos.atual;
  const total = painel.alunosComAcesso;
  const hora = new Date(painel.atualizadoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return <div className="painel-manchete">
    <p className="painel-manchete-escopo">{painel.instituicoes ? `Toda a plataforma${instituicoes === undefined ? '' : ` · ${numero(instituicoes)} ${instituicoes === 1 ? 'instituição' : 'instituições'}`}` : nome ?? 'Sua instituição'}</p>
    <p className="painel-manchete-frase">
      <strong>{numero(ativos)}</strong> de {numero(total)} {total === 1 ? 'aluno participou' : 'alunos participaram'} nos últimos {painel.dias} dias
      <span className="painel-manchete-pct">{percentual(ativos, total)}% de participação</span><PainelInfo chave="participacao" rotulo="Participação" />
    </p>
    <p className="painel-manchete-meta">Atualizado às {hora} · horário de Brasília</p>
  </div>;
}

function PainelConteudo({ p, resumo, base, empresaNome }: { p: PainelAdministrativo; resumo: ResumoAdministrativo | null; base: string; empresaNome?: string }) {
  return <>
    <Manchete painel={p} nome={empresaNome} instituicoes={resumo?.empresasTotal} />
    <Indicadores painel={p} />
    <div className="painel-grade is-principal">
      <PainelAtividade serie={p.serie} dias={p.dias} />
      <PainelEngajamento engajamento={p.engajamento} total={p.alunosComAcesso} />
    </div>
    <div className="painel-grade is-principal">
      <PainelModulos modulos={p.modulos} total={p.alunosComAcesso} />
      <PainelPendencias resumo={resumo} painel={p} base={base} pessoas={`${base}/pessoas`} />
    </div>
    {p.turmas && p.atencao && <div className="painel-grade">
      <PainelTurmas turmas={p.turmas} semTurma={p.alunosSemTurma ?? 0} base={base} dias={p.dias} />
      <PainelAcompanhar alunos={p.atencao} base={base} />
    </div>}
    {p.instituicoes && <PainelInstituicoes instituicoes={p.instituicoes} />}
    <div className="painel-grade">
      <PainelDestaques destaques={p.destaques} dias={p.dias} />
      <PainelJogos jogos={p.jogos} dias={p.dias} />
    </div>
    {p.alunosComAcesso === 0 && <p className="painel-nota">Ainda não há alunos com acesso. Crie um convite ou cadastre alunos para começar.</p>}
    <p className="painel-nota">Ativo é o aluno com ao menos uma aula, missão, quiz ou partida no período. Alunos com acesso desativado ficam fora das contas.</p>
  </>;
}

export function AdminOverviewTab({ empresaId, platform = false, empresaNome, title = 'Visão geral', headerActions }: AdminOverviewTabProps) {
  const [dias, setDias] = useState<PainelPeriodo>(7);
  const resumoKey = platform ? 'admin:platform:summary' : adminQueryKey('summary', empresaId);
  const resumo = useCachedQuery(resumoKey, () => obterResumoAdministrativo(empresaId, platform), { refetchInterval: 60_000 });
  const painel = useCachedQuery(`${resumoKey}:painel:${dias}`, () => obterPainelAdministrativo(dias, empresaId, platform), { refetchInterval: 120_000 });
  const base = !platform && empresaId ? `/admin/empresas/${empresaId}` : '/admin';
  const atualizar = () => { resumo.refetch(); painel.refetch(); };
  const p = painel.data;

  const acoes = <>
    {headerActions}
    <div className="painel-periodo" role="group" aria-label="Período">
      {([7, 30] as const).map((d) => <AppFilterChip key={d} selected={dias === d} onClick={() => setDias(d)}>{d} dias</AppFilterChip>)}
    </div>
    <AppButton variant="ghost" size="sm" onClick={atualizar} disabled={painel.loading}>Atualizar</AppButton>
  </>;

  return <div className="admin-users-content painel">
    <AdminPageHeader title={title} description="Participação dos alunos, progresso nos módulos e pendências da gestão, com comparação ao período anterior." action={acoes} />
    {painel.loading && !p ? <AdminListState kind="loading">Carregando o painel...</AdminListState>
      : painel.error && !p ? <AdminListState kind="error" onRetry={painel.refetch}>Não foi possível carregar o painel. Tente novamente.</AdminListState>
        : p && <PainelConteudo p={p} resumo={resumo.data} base={base} empresaNome={empresaNome} />}
  </div>;
}
