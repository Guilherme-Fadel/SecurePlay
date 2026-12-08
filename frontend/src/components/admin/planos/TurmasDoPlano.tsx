import { useCallback, useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { AdminFeedback } from '@/components/admin/console/AdminFeedback';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { LoadingIndicator } from '@/components/shared/LoadingIndicator';
import { mensagemDeErro } from '@/components/admin/turmas/turmaUi';
import { turmasDoPlano, vincularTurmas, type TurmaParaVincular } from '@/services/planosAula';

type Conflito = { turma_nome: string; plano_titulo: string };

/**
 * "Turmas vinculadas" do plano: as turmas ativas que quem escreveu pode editar. Só entram turmas com o módulo
 * na jornada; turma que já usa outro plano no mesmo módulo/aula pede confirmação para trocar.
 */
export function TurmasDoPlano({ planoId, onMudou }: { planoId: number; onMudou: () => void }) {
  const [turmas, setTurmas] = useState<TurmaParaVincular[] | null>(null);
  const [marcadas, setMarcadas] = useState<Set<number>>(() => new Set());
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const r = await turmasDoPlano(planoId);
      setTurmas(r.turmas);
      setMarcadas(new Set(r.turmas.filter((t) => t.vinculada).map((t) => t.id)));
    } catch (e) { setAviso({ erro: true, texto: mensagemDeErro(e, 'Não foi possível carregar as turmas.') }); }
  }, [planoId]);
  useEffect(() => { void carregar(); }, [carregar]);

  const mudou = Boolean(turmas?.some((t) => t.vinculada !== marcadas.has(t.id)));
  const alternar = (id: number) => setMarcadas((atual) => {
    const proximo = new Set(atual);
    if (proximo.has(id)) proximo.delete(id); else proximo.add(id);
    return proximo;
  });

  const salvar = async () => {
    setSalvando(true);
    setAviso(null);
    const ids = [...marcadas];
    try {
      await vincularTurmas(planoId, ids);
    } catch (e) {
      const conflitos = isAxiosError(e) && e.response?.status === 409 ? (e.response.data as { conflitos?: Conflito[] }).conflitos ?? [] : null;
      if (!conflitos) { setAviso({ erro: true, texto: mensagemDeErro(e, 'Não foi possível salvar as turmas.') }); setSalvando(false); return; }
      const lista = conflitos.map((c) => `${c.turma_nome} usa "${c.plano_titulo}"`).join('; ');
      if (!window.confirm(`${lista}. Trocar pelo plano que você está editando? O outro plano continua na biblioteca.`)) { setSalvando(false); return; }
      try { await vincularTurmas(planoId, ids, true); } catch (e2) { setAviso({ erro: true, texto: mensagemDeErro(e2, 'Não foi possível salvar as turmas.') }); setSalvando(false); return; }
    }
    await carregar();
    onMudou();
    setAviso({ erro: false, texto: ids.length ? 'Turmas salvas. O plano já aparece na jornada delas.' : 'O plano não está mais em nenhuma turma.' });
    setSalvando(false);
  };

  return <section id="turmas-do-plano" className="admin-console-settings-card plano-turmas" aria-labelledby="turmas-do-plano-titulo">
    <p className="aula-status-linha" id="turmas-do-plano-titulo"><strong>Turmas vinculadas</strong> · marque as turmas que vão usar este plano. Só aparecem as suas turmas ativas.</p>
    {aviso && <AdminFeedback variant={aviso.erro ? 'error' : 'success'}>{aviso.texto}</AdminFeedback>}
    {!turmas ? !aviso && <LoadingIndicator label="Carregando turmas" /> : !turmas.length ? <p className="plano-turmas-vazio">Você ainda não tem turmas ativas.</p> : <ul className="plano-turmas-lista">
      {turmas.map((t) => <li key={t.id}>
        <label className={`aula-check${t.elegivel ? '' : ' is-desabilitada'}`}>
          <input type="checkbox" checked={marcadas.has(t.id)} disabled={salvando || (!t.elegivel && !t.vinculada)} onChange={() => alternar(t.id)} />
          <span><strong>{t.nome}</strong>
            <small>{!t.elegivel ? 'O módulo deste plano não está na jornada da turma' : t.vinculada ? 'Usa este plano' : t.outro_plano ? `Usa hoje: ${t.outro_plano.titulo}` : 'Sem plano aqui'}</small>
          </span>
        </label>
      </li>)}
    </ul>}
    {turmas && turmas.length > 0 && <div className="aula-adicionar">
      <AppButton disabled={salvando || !mudou} onClick={() => void salvar()}>{salvando ? 'Salvando…' : 'Salvar turmas'}</AppButton>
      {mudou && <small>Há mudanças nas turmas ainda não salvas.</small>}
    </div>}
  </section>;
}
