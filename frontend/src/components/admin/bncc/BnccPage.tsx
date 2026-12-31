import { useCallback, useState } from 'react';
import type { OrdenacaoGrid } from '@/components/admin/console/AdminDataGrid';
import { AdminPageHeader } from '@/components/admin/AdminListLayout';
import { AppInput } from '@/components/ui/forms/AppInput';
import { AppSelect } from '@/components/ui/forms/AppSelect';
import { ConteudoLista } from '@/components/admin/jogos/ConteudoLista';
import { Campo, FormularioBase } from '@/components/admin/jogos/FormularioBase';
import { mensagemDeErro, useConteudo } from '@/components/admin/jogos/useConteudo';
import { anosDaHabilidade, atualizarHabilidade, criarHabilidade, listarHabilidades, type HabilidadeBncc } from '@/services/bncc';
import '@/components/admin/jogos/jogos.css';
import '@/components/admin/aulas/aulas.css';
import './bncc.css';

interface Rascunho { id?: number; codigo: string; descricao: string; eixo: string; ano_inicial: string; ano_final: string; ativo: boolean }
const VAZIO: Rascunho = { codigo: '', descricao: '', eixo: '', ano_inicial: '', ano_final: '', ativo: true };
const ANOS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const doItem = (h: HabilidadeBncc): Rascunho => ({
  id: h.id, codigo: h.codigo, descricao: h.descricao, eixo: h.eixo,
  ano_inicial: h.ano_inicial ? String(h.ano_inicial) : '', ano_final: h.ano_final ? String(h.ano_final) : '', ativo: h.ativo,
});

/** Erros de campo do backend (`erros: [{ caminho, mensagem }]`) juntos numa frase. */
function erroDoSalvamento(e: unknown): string {
  const erros = (e as { response?: { data?: { erros?: Array<{ mensagem?: string }> } } }).response?.data?.erros;
  const detalhes = Array.isArray(erros) ? erros.map((x) => x.mensagem).filter(Boolean) : [];
  return detalhes.length ? detalhes.join('. ') : mensagemDeErro(e);
}

function SelectAno({ rotulo, valor, onChange }: { rotulo: string; valor: string; onChange: (valor: string) => void }) {
  return <Campo rotulo={rotulo}>
    <AppSelect aria-label={rotulo} value={valor} onChange={(e) => onChange(e.target.value)}>
      <option value="">Sem ano definido</option>
      {ANOS.map((ano) => <option key={ano} value={String(ano)}>{ano}º ano</option>)}
    </AppSelect>
  </Campo>;
}

/**
 * Conteúdo > BNCC (só `platform_admin`; o backend autoriza): catálogo de habilidades e competências que as aulas e
 * os planos de aula marcam. Não há exclusão: a habilidade desativada some do seletor e continua nos relatórios.
 */
export function BnccPage() {
  const [situacao, setSituacao] = useState<'todas' | 'ativas'>('todas');
  const carregar = useCallback((busca: string, page: number, ordenacao: OrdenacaoGrid | null) => listarHabilidades(busca, page, situacao, ordenacao), [situacao]);
  const lista = useConteudo(carregar);
  const [form, setForm] = useState<Rascunho | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const salvar = async () => {
    if (!form) return;
    setSalvando(true);
    setErro(null);
    const dados = {
      codigo: form.codigo, descricao: form.descricao, eixo: form.eixo, ativo: form.ativo,
      ano_inicial: form.ano_inicial ? Number(form.ano_inicial) : null, ano_final: form.ano_final ? Number(form.ano_final) : null,
    };
    try {
      if (form.id) await atualizarHabilidade(form.id, dados);
      else await criarHabilidade(dados);
      setForm(null);
      lista.recarregar();
    } catch (e) { setErro(erroDoSalvamento(e)); } finally { setSalvando(false); }
  };

  return <div className="admin-users-content">
    <AdminPageHeader title="BNCC" description="Habilidades e competências da BNCC que as aulas e os planos de aula podem marcar. As 10 competências gerais já vêm cadastradas; desative em vez de apagar para manter os relatórios." />
    {form ? <FormularioBase titulo={form.id ? 'Editar habilidade' : 'Nova habilidade'} erro={erro} salvando={salvando} onSubmit={() => void salvar()} onCancelar={() => { setForm(null); setErro(null); }}>
      <Campo rotulo="Código (ex.: EF15LP01)">
        <AppInput value={form.codigo} required maxLength={20} autoCapitalize="characters" onChange={(e) => setForm({ ...form, codigo: e.target.value })} />
      </Campo>
      <Campo rotulo="Eixo, componente ou categoria">
        <AppInput value={form.eixo} maxLength={100} onChange={(e) => setForm({ ...form, eixo: e.target.value })} />
      </Campo>
      <Campo rotulo="Descrição" largo>
        <textarea className="app-text-input collectible-textarea" rows={3} required maxLength={600} value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
      </Campo>
      <SelectAno rotulo="Ano inicial" valor={form.ano_inicial} onChange={(ano_inicial) => setForm({ ...form, ano_inicial })} />
      <SelectAno rotulo="Ano final" valor={form.ano_final} onChange={(ano_final) => setForm({ ...form, ano_final })} />
      <label className="aula-check"><input type="checkbox" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} /><span>Ativa (aparece no seletor das aulas e dos planos)</span></label>
    </FormularioBase>
      : <ConteudoLista rotulo="habilidades da BNCC" ordenacao={lista.ordenacao} onOrdenacao={lista.setOrdenacao} dados={lista.dados} erro={lista.erro} busca={lista.busca} onBusca={lista.setBusca} onPagina={lista.setPage}
        onNovo={() => { setErro(null); setForm({ ...VAZIO }); }}
        extra={<AppSelect aria-label="Situação" value={situacao} onChange={(e) => { setSituacao(e.target.value as 'todas' | 'ativas'); lista.setPage(1); }}><option value="todas">Todas</option><option value="ativas">Só ativas</option></AppSelect>}
        titulo={(h: HabilidadeBncc) => `${h.codigo} · ${h.descricao}`}
        detalhe={(h: HabilidadeBncc) => [h.eixo || 'Sem eixo', anosDaHabilidade(h)].filter(Boolean).join(' · ')}
        ativo={(h: HabilidadeBncc) => h.ativo}
        onEditar={(h: HabilidadeBncc) => { setErro(null); setForm(doItem(h)); }} />}
  </div>;
}
