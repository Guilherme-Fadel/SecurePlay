import { useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { Modal } from '@/components/ui/modal';
import { PlatformCompanyFilter } from '@/components/admin/console/PlatformCompanyFilter';
import { baixarCsv } from '@/services/exportacao';

type Tipo = 'usuarios' | 'auditoria';
const CAMINHO: Record<Tipo, string> = { usuarios: 'usuarios/exportar', auditoria: 'auditoria/eventos/exportar' };

/**
 * Exportação da gestão da plataforma: abre uma janela para escolher a empresa (ou todas) antes de
 * gerar o CSV. Cada empresa com linhas no arquivo recebe o registro da exportação na própria auditoria.
 */
export function ExportarPlataforma({ tipo, params, rotulo = 'Exportar CSV', empresaInicial }: { tipo: Tipo; params?: Record<string, string | undefined>; rotulo?: string; empresaInicial?: number }) {
  const [aberto, setAberto] = useState(false);
  const [empresaId, setEmpresaId] = useState<number | undefined>(empresaInicial);
  const [incluir, setIncluir] = useState(false);
  const [baixando, setBaixando] = useState(false);
  const [erro, setErro] = useState(false);
  const baixar = async () => {
    setBaixando(true);
    setErro(false);
    try {
      await baixarCsv(`/platform/admin/empresas/${empresaId ?? 'todas'}/${CAMINHO[tipo]}`, { ...params, ...(tipo === 'usuarios' && incluir ? { dadosPessoais: '1' } : {}) });
      setAberto(false);
    } catch {
      setErro(true);
    } finally {
      setBaixando(false);
    }
  };
  return <>
    <AppButton variant="secondary" size="control" onClick={() => { setErro(false); setEmpresaId(empresaInicial); setAberto(true); }}>{rotulo}</AppButton>
    <Modal open={aberto} onClose={() => { if (!baixando) setAberto(false); }} title={rotulo} maxWidth="520px">
      <div className="exportar-plataforma">
        <p>Escolha de qual empresa exportar. Em &quot;Todas as empresas&quot;, o arquivo traz uma coluna com o nome de cada uma.</p>
        <PlatformCompanyFilter empresaId={empresaId} onChange={setEmpresaId} fieldLabel="Empresa" />
        {tipo === 'usuarios' && <label><input type="checkbox" checked={incluir} onChange={(event) => setIncluir(event.target.checked)} /> Incluir nomes e e-mails (sem isso, só apelidos)</label>}
        <small>A exportação fica registrada na auditoria de cada empresa incluída.</small>
        {erro && <small role="alert">Não foi possível exportar.</small>}
        <div className="exportar-plataforma-acoes">
          <AppButton disabled={baixando} onClick={() => void baixar()}>{baixando ? 'Gerando…' : empresaId ? 'Exportar esta empresa' : 'Exportar todas'}</AppButton>
          <AppButton variant="ghost" disabled={baixando} onClick={() => setAberto(false)}>Cancelar</AppButton>
        </div>
      </div>
    </Modal>
  </>;
}
