import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { resolveConsolePage, turmaIdFromPath, turmaTabFromPath, type TurmaTab } from '@/components/admin/console/consoleNavigation';
import { useCachedQuery } from '@/hooks/useCachedQuery';
import { adminQueryKey } from '@/lib/adminCache';
import { obterJornada, type JornadaEdicao } from '@/services/turmas';
import { TurmasListPage } from './TurmasListPage';
import { TurmaFormPage } from './TurmaFormPage';
import { TurmaJornadaTab } from './TurmaJornadaTab';
import { TurmaJogosNivel } from './TurmaJogosNivel';
import { TurmaAlunosTab } from './TurmaAlunosTab';
import { TurmaPainelTab } from './TurmaPainelTab';
import { TurmaTarefasTab } from './TurmaTarefasTab';
import { TurmaDesafioTab } from './TurmaDesafioTab';
import { TurmaAoVivoTab } from './TurmaAoVivoTab';
import { TurmaProfessoresTab } from './TurmaProfessoresTab';
import { podeEstrutura, podePedagogico, rotaTurma, statusDoErro, type EscopoTurmas } from './turmaUi';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import './turmas.css';

const ABAS: Array<{ id: TurmaTab; label: string; gestao: boolean }> = [
  { id: 'jornada', label: 'Jornada', gestao: false },
  { id: 'painel', label: 'Painel', gestao: false },
  { id: 'tarefas', label: 'Tarefas', gestao: false },
  { id: 'desafio', label: 'Desafio', gestao: false },
  { id: 'ao-vivo', label: 'Ao vivo', gestao: false },
  { id: 'alunos', label: 'Alunos', gestao: false },
  { id: 'professores', label: 'Professores', gestao: true },
  { id: 'dados', label: 'Dados', gestao: true },
];

function Indisponivel({ titulo, texto, voltar }: { titulo: string; texto: string; voltar: string }) {
  return <section className="admin-console-unavailable" role="alert"><h1>{titulo}</h1><p>{texto}</p><Link to={voltar}>Voltar</Link></section>;
}

/** Remonta o formulário de nível quando a turma muda no servidor. */
function chaveDosJogos(turma: JornadaEdicao['turma']): string {
  return `${turma.id}:${turma.ativa}:${turma.faixa_etaria}:${turma.nivel_jogos}:${JSON.stringify(turma.niveis_jogos)}`;
}

/** Turma aberta no console: cabeçalho, abas por rota e o conteúdo da aba. */
function TurmaDetalhe({ escopo, turmaId, aba }: { escopo: EscopoTurmas; turmaId: number; aba: TurmaTab }) {
  const query = useCachedQuery(adminQueryKey('classes', escopo.empresaId, { turmaId, jornada: true }), () => obterJornada(turmaId));
  const [local, setLocal] = useState<JornadaEdicao | null>(null);
  useEffect(() => setLocal(null), [query.data]);
  const jornada = local ?? query.data;
  // Dados da turma é edição da estrutura: coordenação e suporte não abrem.
  const abas = ABAS.filter((item) => (escopo.gestao || !item.gestao) && (item.id !== 'dados' || podeEstrutura(escopo)));
  if (!abas.some((item) => item.id === aba)) return <Indisponivel titulo="Acesso indisponível" texto="Esta seção da turma é da gestão da escola." voltar={rotaTurma(escopo, turmaId, 'jornada')} />;
  if (query.loading && !jornada) return <LoadingIndicator layout="page" label="Carregando turma" />;
  if (!jornada) {
    const naoEncontrada = statusDoErro(query.error) === 404;
    return <section className="admin-console-unavailable" role="alert"><h1>{naoEncontrada ? 'Turma indisponível' : 'Não foi possível carregar a turma'}</h1>{!naoEncontrada && <AppButton variant="ghost" onClick={query.refetch}>Tentar novamente</AppButton>}<Link to={rotaTurma(escopo)}>Voltar às turmas</Link></section>;
  }
  const { turma } = jornada;
  return (
    <div className="admin-users-content turma-detalhe">
      <header className="turma-detalhe-header">
        <Link className="admin-console-back-link" to={rotaTurma(escopo)} aria-label="Voltar às turmas"><ArrowLeft size={15} aria-hidden="true" /><span>Turmas</span></Link>
        <div className="turma-detalhe-titulo">
          <h1>{turma.nome}</h1>
          <span>{turma.ano_letivo}</span>
          <span className={`turma-status ${turma.ativa ? 'is-active' : 'is-archived'}`}>{turma.ativa ? 'Ativa' : 'Arquivada'}</span>
        </div>
      </header>
      <nav className="admin-company-editor-tabs" aria-label="Seções da turma">
        {abas.map((item) => <Link key={item.id} to={rotaTurma(escopo, turmaId, item.id)} aria-current={item.id === aba ? 'page' : undefined}>{item.label}</Link>)}
      </nav>
      {aba === 'jornada' && <TurmaJornadaTab turmaId={turmaId} empresaId={escopo.empresaId} jornada={jornada} somenteLeitura={!podePedagogico(escopo)} onAtualizada={setLocal} />}
      {aba === 'jornada' && <TurmaJogosNivel key={chaveDosJogos(turma)} turmaId={turmaId} empresaId={escopo.empresaId} ativa={turma.ativa} somenteLeitura={!podePedagogico(escopo)} jogos={turma} onSalvo={(jogos) => setLocal({ ...jornada, turma: { ...turma, ...jogos } })} />}
      {aba === 'painel' && <TurmaPainelTab escopo={escopo} turmaId={turmaId} />}
      {aba === 'tarefas' && <TurmaTarefasTab escopo={escopo} turmaId={turmaId} ativa={turma.ativa} />}
      {aba === 'desafio' && <TurmaDesafioTab escopo={escopo} turmaId={turmaId} ativa={turma.ativa} />}
      {aba === 'ao-vivo' && <TurmaAoVivoTab escopo={escopo} turmaId={turmaId} ativa={turma.ativa} />}
      {aba === 'alunos' && <TurmaAlunosTab escopo={escopo} turmaId={turmaId} turmaNome={turma.nome} ativa={turma.ativa} />}
      {aba === 'professores' && <TurmaProfessoresTab escopo={escopo} turmaId={turmaId} ativa={turma.ativa} />}
      {aba === 'dados' && <TurmaFormPage key={`${turma.id}:${turma.nome}:${turma.ano_letivo}:${turma.ativa}:${turma.faixa_etaria}`} escopo={escopo} turma={turma} onSalvo={query.refetch} />}
    </div>
  );
}

/** Páginas de turma do console para gestão (admin/plataforma) e professor. */
export function TurmasPage({ escopo }: { escopo: EscopoTurmas }) {
  const location = useLocation();
  const path = location.pathname.replace(/\/+$/, '');
  const pagina = resolveConsolePage(path).id;
  if (pagina === 'classes') return <TurmasListPage escopo={escopo} />;
  if (pagina === 'new-class')
    return podeEstrutura(escopo) ? <TurmaFormPage escopo={escopo} /> : <Indisponivel titulo="Acesso indisponível" texto="Turmas são criadas pela gestão da escola." voltar={rotaTurma(escopo)} />;
  const turmaId = turmaIdFromPath(path);
  if (pagina === 'class-detail' && turmaId) return <TurmaDetalhe key={turmaId} escopo={escopo} turmaId={turmaId} aba={turmaTabFromPath(path)} />;
  return <Indisponivel titulo="Página indisponível" texto="Esta página de turma não existe." voltar={rotaTurma(escopo)} />;
}
