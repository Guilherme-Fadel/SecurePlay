import { Link } from 'react-router-dom';
import type { PainelAdministrativo } from '@/services/adminPainel';
import type { ResumoAdministrativo } from '@/services/convites';
import { PainelSecao } from './PainelGraficos';
import { haQuanto, numero, percentual } from './painelFormat';

const VerTodos = ({ to, children }: { to: string; children: string }) => <Link className="painel-link" to={to}>{children}</Link>;

export function PainelTurmas({ turmas, semTurma, base, dias }: { turmas: NonNullable<PainelAdministrativo['turmas']>; semTurma: number; base: string; dias: number }) {
  return <PainelSecao titulo="Turmas" info="turmas" texto={`Alunos ativos e aulas concluídas nos últimos ${dias} dias.`} acao={<VerTodos to={`${base}/turmas`}>Ver turmas</VerTodos>}>
    {turmas.length === 0 ? <p className="painel-nota">Nenhuma turma ativa. Crie turmas para acompanhar os alunos por grupo.</p> : <div className="painel-tabela-wrap"><table className="painel-tabela">
      <thead><tr><th scope="col">Turma</th><th scope="col">Alunos</th><th scope="col">Ativos</th><th scope="col">Aulas</th></tr></thead>
      <tbody>{turmas.map((t) => <tr key={t.id}>
        <th scope="row"><Link to={`${base}/turmas/${t.id}/alunos`}>{t.nome}</Link><small>{t.anoLetivo}</small></th>
        <td>{numero(t.alunos)}</td>
        <td><span className="painel-razao"><b>{percentual(t.ativos, t.alunos)}%</b><span className="painel-mini" aria-hidden="true"><i style={{ width: `${percentual(t.ativos, t.alunos)}%` }} /></span><small>{numero(t.ativos)}</small></span></td>
        <td>{numero(t.aulas)}</td>
      </tr>)}</tbody>
    </table></div>}
    {semTurma > 0 && <p className="painel-nota is-alerta">{numero(semTurma)} {semTurma === 1 ? 'aluno ainda não está' : 'alunos ainda não estão'} em nenhuma turma.</p>}
  </PainelSecao>;
}

export function PainelAcompanhar({ alunos, base }: { alunos: NonNullable<PainelAdministrativo['atencao']>; base: string }) {
  return <PainelSecao titulo="Alunos para acompanhar" info="acompanhar" texto="Sem atividade há 14 dias ou mais, começando por quem está parado há mais tempo." acao={<VerTodos to={`${base}/pessoas/usuarios`}>Ver usuários</VerTodos>}>
    {alunos.length === 0 ? <p className="painel-nota">Todos os alunos tiveram alguma atividade nas últimas duas semanas.</p> : <ul className="painel-pessoas">{alunos.map((a) => <li key={a.id}>
      <Link to={`${base}/pessoas/usuarios/${a.id}/editar`}>{a.nome}</Link>
      <small>{a.turma ?? 'Sem turma'}</small>
      <span className={a.ultimaAtividade ? undefined : 'is-nunca'}>{haQuanto(a.ultimaAtividade)}</span>
    </li>)}</ul>}
  </PainelSecao>;
}

export function PainelDestaques({ destaques, dias }: { destaques: PainelAdministrativo['destaques']; dias: number }) {
  return <PainelSecao titulo="Destaques do período" info="destaques" texto={`Alunos que mais somaram XP nos últimos ${dias} dias.`}>
    {destaques.length === 0 ? <p className="painel-nota">Ninguém somou XP neste período ainda.</p> : <ol className="painel-ranking">{destaques.map((d, index) => <li key={d.id}>
      <span className="painel-ranking-pos">{index + 1}</span><strong>{d.nome}</strong><span>{numero(d.xp)} XP</span>
    </li>)}</ol>}
  </PainelSecao>;
}

export function PainelJogos({ jogos, dias }: { jogos: PainelAdministrativo['jogos']; dias: number }) {
  const max = Math.max(1, ...jogos.map((j) => j.partidas));
  return <PainelSecao titulo="Jogos mais jogados" info="jogos" texto={`Partidas concluídas nos últimos ${dias} dias.`}>
    {jogos.length === 0 ? <p className="painel-nota">Nenhuma partida concluída neste período.</p> : <ul className="painel-barras">{jogos.map((j) => <li key={j.slug}>
      <span>{j.titulo}</span>
      <span className="painel-barra" aria-hidden="true"><i style={{ width: `${(j.partidas / max) * 100}%` }} /></span>
      <strong>{numero(j.partidas)}</strong>
      <small>{numero(j.alunos)} {j.alunos === 1 ? 'aluno' : 'alunos'}</small>
    </li>)}</ul>}
  </PainelSecao>;
}

export function PainelInstituicoes({ instituicoes }: { instituicoes: NonNullable<PainelAdministrativo['instituicoes']> }) {
  return <PainelSecao titulo="Instituições mais ativas" info="instituicoes" texto="Ordenadas pelos alunos com atividade nos últimos 7 dias." acao={<VerTodos to="/admin/empresas">Ver instituições</VerTodos>}>
    {instituicoes.length === 0 ? <p className="painel-nota">Nenhuma instituição cadastrada.</p> : <div className="painel-tabela-wrap"><table className="painel-tabela">
      <thead><tr><th scope="col">Instituição</th><th scope="col">Alunos</th><th scope="col">Ativos na semana</th></tr></thead>
      <tbody>{instituicoes.map((i) => <tr key={i.id}>
        <th scope="row"><Link to={`/admin/empresas/${i.id}/resumo`}>{i.nome}</Link></th>
        <td>{numero(i.alunos)}</td>
        <td><span className="painel-razao"><b>{percentual(i.ativos, i.alunos)}%</b><span className="painel-mini" aria-hidden="true"><i style={{ width: `${percentual(i.ativos, i.alunos)}%` }} /></span><small>{numero(i.ativos)}</small></span></td>
      </tr>)}</tbody>
    </table></div>}
  </PainelSecao>;
}

type Pendencia = { chave: string; valor: number; titulo: string; texto: string; to: string };

/** Pendências da gestão; só aparecem destacadas quando pedem ação. */
export function PainelPendencias({ resumo, painel, base, pessoas }: { resumo: ResumoAdministrativo | null; painel: PainelAdministrativo; base: string; pessoas: string }) {
  const itens: Pendencia[] = [
    ...(resumo ? [
      { chave: 'apelidos', valor: resumo.apelidosPendentes, titulo: 'Apelidos para revisar', texto: 'Pedidos de troca aguardando aprovação.', to: `${pessoas}/apelidos` },
      { chave: 'convites', valor: resumo.convitesAtivos, titulo: 'Convites disponíveis', texto: 'Links válidos com usos restantes.', to: `${pessoas}/convites` },
    ] : []),
    { chave: 'vencendo', valor: painel.convitesVencendo, titulo: 'Convites vencendo', texto: 'Expiram nos próximos 7 dias.', to: `${pessoas}/convites` },
    ...(painel.alunosSemTurma !== null ? [{ chave: 'sem-turma', valor: painel.alunosSemTurma, titulo: 'Alunos sem turma', texto: 'Ainda não aparecem no acompanhamento por turma.', to: `${base}/turmas` }] : []),
    ...(painel.turmasSemProfessor != null ? [{ chave: 'sem-professor', valor: painel.turmasSemProfessor, titulo: 'Turmas sem professor', texto: 'Ninguém acompanha essas turmas ainda.', to: `${base}/turmas` }] : []),
    ...(resumo ? [{ chave: 'inativos', valor: resumo.usuariosInativos, titulo: 'Acessos desativados', texto: 'Contas com entrada bloqueada.', to: `${pessoas}/usuarios` }] : []),
  ];
  const pedemAcao = itens.filter((i) => i.valor > 0 && ['apelidos', 'vencendo', 'sem-turma', 'sem-professor'].includes(i.chave)).length;
  return <PainelSecao titulo="Pendências" info="pendencias" texto={pedemAcao ? `${pedemAcao} ${pedemAcao === 1 ? 'item pede' : 'itens pedem'} sua atenção.` : 'Nada urgente no momento.'}>
    <ul className="painel-pendencias">{itens.map((i) => <li key={i.chave} className={i.valor > 0 && ['apelidos', 'vencendo', 'sem-turma', 'sem-professor'].includes(i.chave) ? 'is-acao' : undefined}>
      <Link to={i.to}><strong>{numero(i.valor)}</strong><span>{i.titulo}<small>{i.texto}</small></span></Link>
    </li>)}</ul>
  </PainelSecao>;
}
