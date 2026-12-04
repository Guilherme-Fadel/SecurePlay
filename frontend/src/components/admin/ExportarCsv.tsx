import { useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { baixarCsv } from '@/services/exportacao';

/**
 * Exporta uma lista em CSV. Por padrão leva só apelidos; nomes e e-mails só saem se a pessoa marcar,
 * e cada exportação fica registrada na auditoria da escola.
 */
export function ExportarCsv({ caminho, params, comDadosPessoais = true, rotulo = 'Exportar CSV' }: { caminho: string; params?: Record<string, string | undefined>; comDadosPessoais?: boolean; rotulo?: string }) {
  const [incluir, setIncluir] = useState(false);
  const [baixando, setBaixando] = useState(false);
  const [erro, setErro] = useState(false);
  const baixar = async () => {
    setBaixando(true);
    setErro(false);
    try {
      await baixarCsv(caminho, { ...params, ...(comDadosPessoais && incluir ? { dadosPessoais: '1' } : {}) });
    } catch {
      setErro(true);
    } finally {
      setBaixando(false);
    }
  };
  return <span className="exportar-csv">
    {comDadosPessoais && <label><input type="checkbox" checked={incluir} onChange={(event) => setIncluir(event.target.checked)} /> Incluir nomes e e-mails</label>}
    <AppButton variant="secondary" size="control" disabled={baixando} onClick={() => void baixar()}>{baixando ? 'Gerando…' : rotulo}</AppButton>
    {erro && <small role="alert">Não foi possível exportar.</small>}
  </span>;
}
