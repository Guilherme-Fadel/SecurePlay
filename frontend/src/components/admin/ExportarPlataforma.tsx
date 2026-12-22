import { useEffect, useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { Modal } from '@/components/ui/modal';
import { AppSearchInput } from '@/components/ui/forms/AppSearchInput';
import { listarEmpresasPaginadas, type EmpresaAdministravel } from '@/services/admin';
import { baixarArquivo, type FormatoExportacao } from '@/services/exportacao';
import { EscolhaDeFormato, rotuloDoBotaoDeBaixar } from './EscolhaDeFormato';

type Tipo = 'usuarios' | 'auditoria';
const CAMINHO: Record<Tipo, string> = { usuarios: 'usuarios/exportar', auditoria: 'auditoria/eventos/exportar' };

/** Uma página pode repetir empresas da anterior se a lista mudar entre as buscas. */
const semRepetir = (empresas: EmpresaAdministravel[]) => [...new Map(empresas.map((empresa) => [empresa.id, empresa])).values()];

/** Lista de empresas dentro da própria janela (sem painel flutuante, que ficaria atrás do modal). */
function EscolherEmpresa({ empresaId, onChange }: { empresaId?: number; onChange: (id?: number) => void }) {
  const [busca, setBusca] = useState('');
  const [pagina, setPagina] = useState(1);
  const [itens, setItens] = useState<EmpresaAdministravel[]>([]);
  const [total, setTotal] = useState(1);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => { setPagina(1); }, [busca]);
  useEffect(() => {
    let ativo = true;
    const timer = setTimeout(() => {
      setCarregando(true);
      setErro(false);
      listarEmpresasPaginadas({ page: pagina, pageSize: 25, search: busca, sort: 'asc' })
        .then((dados) => { if (!ativo) return; setTotal(dados.totalPages); setItens((atuais) => semRepetir(pagina === 1 ? dados.items : [...atuais, ...dados.items])); })
        .catch(() => { if (ativo) setErro(true); })
        .finally(() => { if (ativo) setCarregando(false); });
    }, 250);
    return () => { ativo = false; clearTimeout(timer); };
  }, [busca, pagina, tentativa]);
  return <div className="exportar-plataforma-empresas" role="group" aria-label="Empresa">
    <AppSearchInput label="Buscar empresa" placeholder="Buscar empresa pelo nome" value={busca} onChange={(event) => setBusca(event.target.value)} />
    <div className="exportar-plataforma-lista">
      <button type="button" aria-pressed={!empresaId} className={!empresaId ? 'is-active' : ''} onClick={() => onChange(undefined)}>Todas as empresas</button>
      {itens.map((empresa) => <button type="button" aria-pressed={empresa.id === empresaId} key={empresa.id} className={empresa.id === empresaId ? 'is-active' : ''} onClick={() => onChange(empresa.id)}>{empresa.nome}</button>)}
      {carregando && <small role="status">Carregando empresas…</small>}
      {!carregando && !erro && !itens.length && <small>Nenhuma empresa encontrada.</small>}
      {erro && <><small role="alert">Não foi possível carregar as empresas.</small><button type="button" className="exportar-plataforma-mais" onClick={() => setTentativa((atual) => atual + 1)}>Tentar novamente</button></>}
      {!carregando && !erro && pagina < total && <button type="button" className="exportar-plataforma-mais" onClick={() => setPagina((atual) => atual + 1)}>Carregar mais</button>}
    </div>
  </div>;
}

/**
 * Exportação da gestão da plataforma: abre uma janela para escolher a empresa (ou todas) antes de
 * gerar o CSV ou o PDF. Cada empresa com linhas no arquivo recebe o registro da exportação na própria auditoria.
 */
export function ExportarPlataforma({ tipo, params, rotulo = 'Exportar', empresaInicial }: { tipo: Tipo; params?: Record<string, string | undefined>; rotulo?: string; empresaInicial?: number }) {
  const [aberto, setAberto] = useState(false);
  const [empresaId, setEmpresaId] = useState<number | undefined>(empresaInicial);
  const [incluir, setIncluir] = useState(false);
  const [formato, setFormato] = useState<FormatoExportacao>('csv');
  const [baixando, setBaixando] = useState(false);
  const [erro, setErro] = useState(false);
  const baixar = async () => {
    setBaixando(true);
    setErro(false);
    try {
      await baixarArquivo(`/platform/admin/empresas/${empresaId ?? 'todas'}/${CAMINHO[tipo]}`, { ...params, formato, ...(tipo === 'usuarios' && incluir ? { dadosPessoais: '1' } : {}) });
      setAberto(false);
    } catch {
      setErro(true);
    } finally {
      setBaixando(false);
    }
  };
  return <>
    <AppButton variant="secondary" size="control" onClick={() => { setErro(false); setEmpresaId(empresaInicial); setIncluir(false); setAberto(true); }}>{rotulo}</AppButton>
    <Modal open={aberto} onClose={() => { if (!baixando) setAberto(false); }} title={rotulo} maxWidth="520px">
      <div className="exportar-plataforma">
        <p>Escolha de qual empresa exportar. Em &quot;Todas as empresas&quot;, o arquivo traz uma coluna com o nome de cada uma.</p>
        <EscolherEmpresa empresaId={empresaId} onChange={setEmpresaId} />
        <EscolhaDeFormato valor={formato} onChange={setFormato} disabled={baixando} />
        {tipo === 'usuarios' && <label><input type="checkbox" checked={incluir} onChange={(event) => setIncluir(event.target.checked)} /> Incluir nomes e e-mails (sem isso, só apelidos)</label>}
        <small>A exportação fica registrada na auditoria de cada empresa incluída.{formato === 'pdf' ? ' O PDF traz até 2.000 linhas; para listas maiores, use o CSV.' : ''}</small>
        {erro && <small role="alert">Não foi possível exportar.</small>}
        <div className="admin-console-setting-actions">
          <AppButton variant="ghost" disabled={baixando} onClick={() => setAberto(false)}>Cancelar</AppButton>
          <AppButton disabled={baixando} onClick={() => baixar()}>{baixando ? 'Gerando…' : `${rotuloDoBotaoDeBaixar(formato)}${empresaId ? '' : ' de todas'}`}</AppButton>
        </div>
      </div>
    </Modal>
  </>;
}
