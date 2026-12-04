import { useState } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';
import { AppInput } from '@/components/ui/forms/AppInput';
import { alterarStatusEmLote } from '@/services/convites';

interface Props {
  ids: number[];
  plataforma?: boolean;
  onLimpar: () => void;
  onConcluido: (mensagem: string) => void;
}

/** Barra de ações em lote: inativar ou reativar os usuários marcados, com um motivo único auditado por pessoa. */
export function UsuariosLoteBar({ ids, plataforma = false, onLimpar, onConcluido }: Props) {
  const [motivo, setMotivo] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const valido = motivo.trim().length >= 5;

  const aplicar = async (ativar: boolean) => {
    const verbo = ativar ? 'Reativar' : 'Inativar';
    if (!window.confirm(`${verbo} o acesso de ${ids.length} usuário(s)?`)) return;
    setSalvando(true);
    setErro(null);
    try {
      const resultado = await alterarStatusEmLote(ids, ativar, motivo.trim(), plataforma);
      const falhas = resultado.falhas.length;
      onConcluido(
        `${resultado.alterados.length} usuário(s) ${ativar ? 'reativado(s)' : 'inativado(s)'}.${falhas ? ` ${falhas} não puderam ser alterados (ex.: a própria conta ou gestão da plataforma).` : ''}`,
      );
    } catch (e) {
      const mensagem = (e as { response?: { data?: { message?: unknown } } }).response?.data?.message;
      setErro(typeof mensagem === 'string' ? mensagem : 'Não foi possível concluir a ação em lote.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="admin-user-reason-form" role="group" aria-label="Ações em lote">
      <strong>{ids.length} selecionado(s)</strong>
      <AppInput
        aria-label="Motivo da ação em lote"
        value={motivo}
        maxLength={300}
        placeholder="Motivo (5 a 300 caracteres), registrado na auditoria"
        onChange={(event) => setMotivo(event.target.value)}
        disabled={salvando}
      />
      {erro && <small role="alert">{erro}</small>}
      <div className="flex flex-wrap gap-2">
        <AppButton size="sm" variant="ghost" disabled={!valido || salvando} onClick={() => void aplicar(false)}>Inativar selecionados</AppButton>
        <AppButton size="sm" variant="ghost" disabled={!valido || salvando} onClick={() => void aplicar(true)}>Reativar selecionados</AppButton>
        <AppButton size="sm" variant="ghost" disabled={salvando} onClick={onLimpar}>Limpar seleção</AppButton>
      </div>
    </div>
  );
}
