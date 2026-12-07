import { api } from './api';
import { normalizarPreferencias, type PreferenciasAcessibilidade } from '@/lib/acessibilidade';

/** Preferências de acessibilidade da própria conta (o backend usa o id da sessão). */
export async function obterAcessibilidade(): Promise<PreferenciasAcessibilidade> {
  return normalizarPreferencias((await api.get('/usuarios/me/acessibilidade')).data);
}

export async function salvarAcessibilidade(prefs: PreferenciasAcessibilidade): Promise<PreferenciasAcessibilidade> {
  return normalizarPreferencias((await api.put('/usuarios/me/acessibilidade', prefs)).data);
}
