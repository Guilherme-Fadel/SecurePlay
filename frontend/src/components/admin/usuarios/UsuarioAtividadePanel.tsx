import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { obterAtividadeAlunoDaTurma, obterAtividadeUsuario } from '@/services/usuarioAtividade';
import { TIPO_ATIVIDADE, dataHora, quandoRelativo } from './acessoFormat';
import './usuario-atividade.css';

const numero = (value: number) => value.toLocaleString('pt-BR');

/** Acesso, segurança e progresso de uma conta, na ficha do usuário. */
export function UsuarioAtividadePanel({ usuarioId, empresaId, role, turmaId }: { usuarioId: number; empresaId?: number; role: string; turmaId?: number }) {
  const { data, loading, error, refetch } = useCachedQuery(adminQueryKey('users', empresaId, { atividade: usuarioId, turmaId }), () => (turmaId ? obterAtividadeAlunoDaTurma(turmaId, usuarioId) : obterAtividadeUsuario(usuarioId, empresaId)));
  const gestao = ['admin', 'coordinator', 'platform_admin', 'support'].includes(role);
  return <section className="usuario-atividade" aria-busy={loading}>
    <header><h2>Acesso e atividade</h2><p>Último uso é a última vez que a conta usou a plataforma logada, registrado com intervalo de até 5 minutos. Atividade de aprendizagem considera aulas, quizzes, missões e jogos.</p></header>
    {loading && !data ? <p className="usuario-atividade-nota" role="status">Carregando atividade...</p>
      : error && !data ? <p className="usuario-atividade-nota" role="alert">Não foi possível carregar a atividade. <AppButton variant="ghost" size="sm" onClick={refetch}>Tentar novamente</AppButton></p>
        : data && <>
          <dl className="usuario-atividade-acessos">
            <div><dt>Último uso</dt><dd><strong>{quandoRelativo(data.ultimoUso)}</strong><small>{dataHora(data.ultimoUso)}</small></dd></div>
            <div><dt>Último login</dt><dd><strong>{quandoRelativo(data.ultimoLogin)}</strong><small>{dataHora(data.ultimoLogin)}</small></dd></div>
            <div><dt>Última atividade de aprendizagem</dt><dd><strong>{quandoRelativo(data.ultimaAtividade)}</strong><small>{dataHora(data.ultimaAtividade)}</small></dd></div>
            <div><dt>{gestao ? 'Segurança' : 'Conta'}</dt><dd><strong>{gestao ? (data.mfaAtivo ? 'Verificação em duas etapas ativa' : 'Sem verificação em duas etapas') : data.emailConfirmadoEm ? 'E-mail confirmado' : 'Sem e-mail confirmado'}</strong><small>{data.emailConfirmadoEm ? `E-mail confirmado em ${dataHora(data.emailConfirmadoEm)}` : gestao ? 'E-mail sem confirmação registrada' : 'Pode entrar por usuário ou código da escola'}</small></dd></div>
          </dl>
          {!data.ultimoLogin && !data.ultimoUso && <p className="usuario-atividade-nota">O registro de acessos começou com esta versão. Contas que não entraram desde então aparecem como "Sem registro".</p>}
          {role === 'user' && <>
            <dl className="usuario-atividade-totais">
              {[
                ['XP total', data.xpTotal], ['Sequência atual', data.sequenciaAtual], ['Aulas concluídas', data.aulasConcluidas], ['Módulos concluídos', data.modulosConcluidos],
                ['Missões diárias', data.missoesConcluidas], ['Partidas', data.partidas], ['Atividades em 30 dias', data.atividadesUltimos30Dias],
              ].map(([rotulo, valor]) => <div key={rotulo}><dt>{rotulo}</dt><dd>{numero(Number(valor))}</dd></div>)}
            </dl>
            <h3>Atividades recentes</h3>
            {data.recentes.length === 0 ? <p className="usuario-atividade-nota">Nenhuma atividade registrada ainda.</p> : <ol className="usuario-atividade-recentes">{data.recentes.map((item, index) => <li key={`${item.tipo}:${item.quando}:${index}`}>
              <span>{TIPO_ATIVIDADE[item.tipo] ?? 'Atividade'}</span>
              <strong>{item.titulo ?? '—'}</strong>
              <small>{dataHora(item.quando)}{item.xp ? ` · +${numero(item.xp)} XP` : ''}</small>
            </li>)}</ol>}
          </>}
        </>}
  </section>;
}
