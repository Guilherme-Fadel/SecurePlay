import { useCallback, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Pencil, Plus } from 'lucide-react';
import { AdminPageHeader, AdminListToolbar } from '@/components/admin/AdminListLayout';
import { AdminDataGrid, type AdminDataGridColumn, type OrdenacaoGrid } from '@/components/admin/console/AdminDataGrid';
import { AdminGridPagination } from '@/components/admin/console/AdminGridPagination';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { AdminAcoesMenu } from '@/components/admin/AdminAcoesMenu';
import { AppSearchInput } from '@/components/ui/forms/AppSearchInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { useConteudo, mensagemDeErro } from '@/components/admin/jogos/useConteudo';
import { duplicarPlano, excluirPlano, listarPlanos, type PlanoResumo, type TipoPlano } from '@/services/planosAula';
import { novoPlanoPath, planoPath, planosPath, tipoDosPlanos } from './planosRotas';
import './planos.css';

const dataBr = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '');

const TEXTO: Record<TipoPlano, { titulo: string; novo: string; vazio: string }> = {
  modulo: {
    titulo: 'Planos de módulo',
    novo: 'Novo plano de módulo',
    vazio: 'Nenhum plano de módulo ainda. Um plano de módulo cobre o módulo inteiro na turma.',
  },
  aula: {
    titulo: 'Planos de aula',
    novo: 'Novo plano de aula',
    vazio: 'Nenhum plano de aula ainda. Um plano de aula cobre uma aula do módulo.',
  },
};

/**
 * Planos (P6): biblioteca de planos de módulo e de aula. O professor escreve uma vez e vincula nas turmas dele;
 * direção e coordenação também veem os planos da escola (só leitura, podem duplicar). O backend decide o escopo.
 */
export function PlanosPage({ gestao }: { gestao: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const tipo = tipoDosPlanos(location.pathname);
  const [de, setDe] = useState<'meus' | 'escola'>('meus');
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string } | null>(null);
  const [selecionado, setSelecionado] = useState<number | null>(null);
  const carregar = useCallback((busca: string, page: number, ordenacao: OrdenacaoGrid | null) => listarPlanos({ tipo, de, busca, page, ordenacao }), [tipo, de]);
  const lista = useConteudo(carregar);
  const texto = TEXTO[tipo];

  const duplicar = async (plano: PlanoResumo) => {
    setAviso(null);
    try {
      const copia = await duplicarPlano(plano.id);
      navigate(planoPath(copia.id), { state: { aviso: 'Cópia criada na sua biblioteca. Ajuste o que precisar e vincule às suas turmas.' } });
    } catch (e) { setAviso({ erro: true, texto: mensagemDeErro(e) }); }
  };

  const excluir = async (plano: PlanoResumo) => {
    const turmas = plano.turmas ? ` Ele sai de ${plano.turmas === 1 ? '1 turma' : `${plano.turmas} turmas`}.` : '';
    if (!window.confirm(`Excluir "${plano.titulo}"?${turmas} Não dá para desfazer.`)) return;
    setAviso(null);
    try {
      await excluirPlano(plano.id);
      setAviso({ erro: false, texto: 'Plano excluído.' });
      lista.recarregar();
    } catch (e) { setAviso({ erro: true, texto: mensagemDeErro(e) }); }
  };

  const columns: AdminDataGridColumn<PlanoResumo>[] = [
    { key: 'edit', label: 'Editar', className: 'admin-grid-icon-column', render: (p) => <Link className="admin-grid-icon-action" to={planoPath(p.id)} aria-label={`${p.meu ? 'Editar' : 'Abrir'} ${p.titulo}`} title={p.meu ? 'Editar' : 'Abrir'}><Pencil size={16} aria-hidden="true" /></Link> },
    { key: 'plano', label: 'Plano', ordenar: 'texto', render: (p) => <><strong>{p.titulo}</strong><small>{p.aula ? `${p.modulo.titulo} · ${p.aula.titulo}` : p.modulo.titulo}</small></> },
    ...(de === 'escola' ? [{ key: 'autor', label: 'Escrito por', ordenar: 'texto' as const, render: (p: PlanoResumo) => (p.meu ? 'Você' : p.autor?.nome ?? 'Conta removida') }] : []),
    { key: 'turmas', label: 'Turmas', ordenar: 'numero', render: (p) => <span className={`admin-user-status ${p.turmas ? 'is-active' : 'is-inactive'}`}>{p.turmas ? (p.turmas === 1 ? '1 turma' : `${p.turmas} turmas`) : 'Sem turma'}</span> },
    { key: 'data', label: 'Atualizado', ordenar: 'data', render: (p) => dataBr(p.updated_at) },
    { key: 'acoes', label: 'Ações', className: 'admin-acoes-celula', render: (p) => <AdminAcoesMenu rotulo={`Ações de ${p.titulo}`} acoes={[
      { chave: 'abrir', rotulo: p.meu ? 'Editar' : 'Abrir', to: planoPath(p.id) },
      p.meu && { chave: 'turmas', rotulo: 'Turmas vinculadas', to: `${planoPath(p.id)}#turmas` },
      { chave: 'duplicar', rotulo: 'Duplicar', onSelect: () => duplicar(p) },
      p.meu && { chave: 'excluir', rotulo: 'Excluir', perigo: true, onSelect: () => excluir(p) },
    ]} /> },
  ];

  return <div className="admin-users-content">
    <AdminPageHeader title="Planos" description="Escreva o plano uma vez e use nas suas turmas. Plano de módulo cobre o módulo inteiro; plano de aula cobre uma aula. Na jornada da turma, cada módulo e cada aula mostra o plano vinculado." />
    <nav className="admin-company-editor-tabs" aria-label="Tipos de plano">
      <Link to={planosPath('modulo')} aria-current={tipo === 'modulo' ? 'page' : undefined}>Planos de módulo</Link>
      <Link to={planosPath('aula')} aria-current={tipo === 'aula' ? 'page' : undefined}>Planos de aula</Link>
    </nav>
    {aviso && <AdminFeedback variant={aviso.erro ? 'error' : 'success'}>{aviso.texto}</AdminFeedback>}
    <AdminDataGrid
      className="planos-grid"
      columns={columns}
      rows={lista.dados?.items ?? []}
      rowKey={(p) => p.id}
      selectedKey={selecionado}
      onSelectRow={(p) => setSelecionado(p.id)}
      onOpenRow={(p) => navigate(planoPath(p.id))}
      ordenacao={lista.ordenacao}
      onOrdenacaoChange={lista.setOrdenacao}
      loading={!lista.erro && !lista.dados}
      error={lista.erro ? 'Não foi possível carregar os planos. Tente novamente.' : undefined}
      onRetry={lista.recarregar}
      empty={lista.busca ? 'Nenhum plano encontrado para a busca.' : de === 'escola' ? 'A escola ainda não tem planos deste tipo.' : texto.vazio}
      toolbar={<AdminListToolbar actions={<Link className="admin-console-primary-link" to={novoPlanoPath({ tipo })}><Plus size={16} aria-hidden="true" />{texto.novo}</Link>}>
        <AppSearchInput label={`Buscar em ${texto.titulo.toLowerCase()}`} value={lista.busca} onChange={(event) => lista.setBusca(event.target.value)} placeholder="Buscar por nome, módulo ou aula" />
        {gestao && <AppSelect aria-label="De quem" value={de} onChange={(e) => { setDe(e.target.value as 'meus' | 'escola'); lista.setPage(1); }}>
          <option value="meus">Meus planos</option>
          <option value="escola">Todos da escola</option>
        </AppSelect>}
      </AdminListToolbar>}
      footer={lista.dados && !lista.erro ? <AdminGridPagination page={lista.dados.page} total={lista.dados.total} totalPages={lista.dados.totalPages} ariaLabel={`Paginação de ${texto.titulo.toLowerCase()}`} onPageChange={lista.setPage} /> : null}
    />
  </div>;
}
