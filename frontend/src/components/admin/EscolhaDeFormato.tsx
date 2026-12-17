import { useId } from 'react';
import type { FormatoExportacao } from '@/services/exportacao';

const OPCOES: Array<{ valor: FormatoExportacao; titulo: string; dica: string }> = [
  { valor: 'csv', titulo: 'Planilha (CSV)', dica: 'Abre no Excel ou no Planilhas Google, para filtrar e fazer contas.' },
  { valor: 'pdf', titulo: 'PDF para imprimir', dica: 'Tabela formatada com a marca, pronta para imprimir ou enviar.' },
];

/** Escolha entre CSV e PDF nas janelas de exportação. Rádios nativos: teclado e leitor de tela sem nada extra. */
export function EscolhaDeFormato({ valor, onChange, disabled }: { valor: FormatoExportacao; onChange: (valor: FormatoExportacao) => void; disabled?: boolean }) {
  const nome = useId();
  return <fieldset className="exportar-formato" disabled={disabled}>
    <legend>Formato do arquivo</legend>
    {OPCOES.map((opcao) => <label key={opcao.valor} className={valor === opcao.valor ? 'is-active' : undefined}>
      <input type="radio" name={nome} value={opcao.valor} checked={valor === opcao.valor} onChange={() => onChange(opcao.valor)} />
      <span><strong>{opcao.titulo}</strong><small>{opcao.dica}</small></span>
    </label>)}
  </fieldset>;
}

export const rotuloDoBotaoDeBaixar = (formato: FormatoExportacao) => (formato === 'pdf' ? 'Baixar PDF' : 'Baixar CSV');
