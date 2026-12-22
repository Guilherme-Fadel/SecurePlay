import type { FormEvent, ReactNode } from 'react';
import { AppButton } from '@/components/ui/buttons/AppButton';

/** Moldura do formulário de edição: erro, salvar e cancelar. */
export function FormularioBase({ titulo, erro, salvando, onSubmit, onCancelar, children }: {
  titulo: string; erro: string | null; salvando: boolean; onSubmit: () => void; onCancelar: () => void; children: ReactNode;
}) {
  return <form className="jogos-form" onSubmit={(event: FormEvent) => { event.preventDefault(); onSubmit(); }}>
    <h2>{titulo}</h2>
    <div className="admin-form-grid">{children}</div>
    {erro && <p role="alert" className="jogos-erro">{erro}</p>}
    <div className="jogos-form-acoes">
      <AppButton type="submit" size="sm" disabled={salvando}>{salvando ? 'Salvando...' : 'Salvar'}</AppButton>
      <AppButton type="button" variant="ghost" size="sm" disabled={salvando} onClick={onCancelar}>Cancelar</AppButton>
    </div>
  </form>;
}

export function Campo({ rotulo, largo, children }: { rotulo: string; largo?: boolean; children: ReactNode }) {
  return <label className={`admin-console-setting-field${largo ? ' is-wide' : ''}`}><span>{rotulo}</span>{children}</label>;
}
