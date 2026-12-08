import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { AdminPageHeader } from '@/components/admin/AdminListLayout';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { mensagemDeErro } from '@/components/admin/turmas/turmaUi';
import { chosenModuleArtwork, getModuleArtwork } from '@/lib/staticArtwork';
import { detalheModulo, listarModulosAdmin, type ModuloAdmin, type ModuloDetalheAdmin } from '@/services/adminAulas';
import { AulasDoModulo } from './AulasDoModulo';
import { PlanoAulaEditor } from '@/components/admin/planos/PlanoAulaEditor';
import { ModuloForm, NOME_NIVEL } from './ModuloForm';
import { MODULOS_PATH, moduloPath, type AbaModulo, type RotaModulos } from './aulasRotas';

const arteDe = (m: ModuloAdmin) => chosenModuleArtwork(m.arte, m.arte_url) ?? getModuleArtwork({ title: m.title, thumbnail: m.arte, artworkUrl: null });

function useModulos() {
  const [modulos, setModulos] = useState<ModuloAdmin[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const carregar = useCallback(async () => {
    try { setModulos(await listarModulosAdmin()); setErro(null); } catch (e) { setErro(mensagemDeErro(e, 'Não foi possível carregar os módulos.')); }
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);
  return { modulos, erro, carregar };
}

const trilhasDe = (modulos: ModuloAdmin[] | null) => [...new Set((modulos ?? []).map((m) => m.learning_path))];

function Lista({ modulos }: { modulos: ModuloAdmin[] }) {
  const porTrilha = trilhasDe(modulos).map((trilha) => [trilha, modulos.filter((m) => m.learning_path === trilha)] as const);
  return <>{porTrilha.map(([trilha, lista]) => <section key={trilha} className="modulo-trilha" aria-label={`Trilha ${trilha}`}>
    {porTrilha.length > 1 && <h2>Trilha {trilha}</h2>}
    <ul className="modulo-cards">
      {lista.map((m) => <li key={m.id}>
        <Link className="modulo-card" to={moduloPath(m.id)}>
          <img src={arteDe(m)} alt="" />
          <span className="modulo-card-texto">
            <strong>{m.title}</strong>
            <small>{NOME_NIVEL[m.difficulty] ?? m.difficulty} · {m.aulas.length} {m.aulas.length === 1 ? 'aula' : 'aulas'}</small>
          </span>
          <span className={`aula-chip is-${m.active ? 'ar' : 'oculta'}`}>{m.active ? 'Visível' : 'Oculto'}</span>
        </Link>
      </li>)}
    </ul>
  </section>)}</>;
}

function PaginaModulo({ moduloId, aba, modulos, recarregar }: { moduloId: number; aba: AbaModulo; modulos: ModuloAdmin[]; recarregar: () => Promise<void> }) {
  const navigate = useNavigate();
  const [detalhe, setDetalhe] = useState<ModuloDetalheAdmin | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    detalheModulo(moduloId).then(setDetalhe, (e: unknown) => setErro(mensagemDeErro(e, 'Não foi possível abrir o módulo.')));
  }, [moduloId]);
  const resumo = modulos.find((m) => m.id === moduloId);
  if (erro || (!resumo && modulos.length)) return <section className="admin-console-unavailable" role="alert"><h1>Módulo indisponível</h1><p>{erro}</p><Link to={MODULOS_PATH}>Voltar</Link></section>;
  if (!resumo || !detalhe) return <LoadingIndicator layout="page" label="Carregando módulo" />;
  return <div className="admin-users-content aula-lista">
    <AdminPageHeader title={detalhe.title} description="Aulas do módulo na ordem em que o aluno vê, os dados do módulo e o plano de aula do professor. A ordem dos módulos em cada turma fica na tela da turma."
      action={<Link className="admin-console-back-link" to={MODULOS_PATH}>Módulos</Link>} />
    <nav className="admin-company-editor-tabs" aria-label="Partes do módulo">
      <Link to={moduloPath(moduloId, 'aulas')} aria-current={aba === 'aulas' ? 'page' : undefined}>Aulas</Link>
      <Link to={moduloPath(moduloId, 'dados')} aria-current={aba === 'dados' ? 'page' : undefined}>Dados do módulo</Link>
      <Link to={moduloPath(moduloId, 'plano')} aria-current={aba === 'plano' ? 'page' : undefined}>Plano de aula</Link>
    </nav>
    <div className="collectible-form-scroll">
      {aba === 'aulas' && <AulasDoModulo modulo={resumo} onMudou={recarregar} />}
      {aba === 'plano' && <PlanoAulaEditor moduloId={moduloId} />}
      {aba === 'dados' && <ModuloForm key={detalhe.id} modulo={detalhe} trilhas={trilhasDe(modulos)} totalAulas={resumo.aulas.length}
            onSalvo={(salvo) => { setDetalhe(salvo); void recarregar(); }}
            onExcluido={() => { void recarregar(); navigate(MODULOS_PATH); }} />}
    </div>
  </div>;
}

/** Módulos > módulo > aulas. Criar e editar módulos; as aulas abrem no editor de aula. */
export function ModulosPage({ rota }: { rota: RotaModulos }) {
  const navigate = useNavigate();
  const { modulos, erro, carregar } = useModulos();
  if (!modulos && !erro) return <LoadingIndicator layout="page" label="Carregando módulos" />;
  if (rota.tipo === 'modulo') return <PaginaModulo key={rota.moduloId} moduloId={rota.moduloId} aba={rota.aba} modulos={modulos ?? []} recarregar={carregar} />;
  if (rota.tipo === 'novo') return <div className="admin-users-content aula-lista">
    <AdminPageHeader title="Novo módulo" description="Cadastre o módulo e depois crie as aulas dentro dele." action={<Link className="admin-console-back-link" to={MODULOS_PATH}>Módulos</Link>} />
    <div className="collectible-form-scroll">
      <ModuloForm trilhas={trilhasDe(modulos)} onSalvo={(m) => { void carregar(); navigate(moduloPath(m.id)); }} />
    </div>
  </div>;
  return <div className="admin-users-content aula-lista">
    <AdminPageHeader title="Módulos" description="Os módulos da plataforma e as aulas de cada um. Módulo e aula novos nascem ocultos até você publicar."
      action={<Link className="admin-console-primary-link" to={`${MODULOS_PATH}/novo`}><Plus size={16} aria-hidden="true" />Novo módulo</Link>} />
    {erro && <AdminFeedback variant="error">{erro}</AdminFeedback>}
    <div className="collectible-form-scroll">
      {modulos && <Lista modulos={modulos} />}
    </div>
  </div>;
}
