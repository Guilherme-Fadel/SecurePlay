import { useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { Modal } from '@/components/ui/modal';
import { baixarArquivo, type FormatoExportacao } from '@/services/exportacao';
import { EscolhaDeFormato, rotuloDoBotaoDeBaixar } from './EscolhaDeFormato';

/**
 * Exporta uma lista em CSV (planilha) ou PDF (para imprimir). Por padrão leva só apelidos; nomes e
 * e-mails só saem se a pessoa marcar, e cada exportação fica registrada na auditoria da escola.
 */
export function ExportarLista({ caminho, params, comDadosPessoais = true, rotulo = 'Exportar', controle }: {
  caminho: string;
  params?: Record<string, string | undefined>;
  comDadosPessoais?: boolean;
  rotulo?: string;
  /** Janela aberta por fora (ex.: item de um menu "Mais ações"): sem o botão próprio. */
  controle?: { aberto: boolean; onFechar: () => void };
}) {
  const [abertoAqui, setAbertoAqui] = useState(false);
  const aberto = controle ? controle.aberto : abertoAqui;
  const setAberto = (valor: boolean) => { if (controle) { if (!valor) controle.onFechar(); } else setAbertoAqui(valor); };
  const [formato, setFormato] = useState<FormatoExportacao>('csv');
  const [incluir, setIncluir] = useState(false);
  const [baixando, setBaixando] = useState(false);
  const [erro, setErro] = useState(false);
  const baixar = async () => {
    setBaixando(true);
    setErro(false);
    try {
      await baixarArquivo(caminho, { ...params, formato, ...(comDadosPessoais && incluir ? { dadosPessoais: '1' } : {}) });
      setAberto(false);
    } catch {
      setErro(true);
    } finally {
      setBaixando(false);
    }
  };
  return <>
    {!controle && <AppButton variant="secondary" size="control" onClick={() => { setErro(false); setIncluir(false); setAberto(true); }}>{rotulo}</AppButton>}
    <Modal open={aberto} onClose={() => { if (!baixando) setAberto(false); }} title={rotulo} maxWidth="520px">
      <div className="exportar-plataforma">
        <EscolhaDeFormato valor={formato} onChange={setFormato} disabled={baixando} />
        {comDadosPessoais && <label><input type="checkbox" checked={incluir} disabled={baixando} onChange={(event) => setIncluir(event.target.checked)} /> Incluir nomes e e-mails (sem isso, só apelidos)</label>}
        <small>A exportação fica registrada na auditoria da escola.{formato === 'pdf' ? ' O PDF traz até 2.000 linhas; para listas maiores, use o CSV.' : ''}</small>
        {erro && <small role="alert">Não foi possível exportar.</small>}
        <div className="admin-console-setting-actions">
          <AppButton variant="ghost" disabled={baixando} onClick={() => setAberto(false)}>Cancelar</AppButton>
          <AppButton disabled={baixando} onClick={() => baixar()}>{baixando ? 'Gerando…' : rotuloDoBotaoDeBaixar(formato)}</AppButton>
        </div>
      </div>
    </Modal>
  </>;
}
