/**
 * Faixas de cor da Saúde do sistema, para quem não é técnico: cada número vira um sinal
 * (verde, amarelo, laranja, vermelho ou cinza) com uma frase curta do que ele quer dizer.
 * As faixas valem para o plano atual (Render free com 512 MB e banco na nuvem).
 */
export type Nivel = 'bom' | 'atencao' | 'alerta' | 'critico' | 'sem';

export const NOME_NIVEL: Record<Nivel, string> = {
  bom: 'Bom', atencao: 'Atenção', alerta: 'Preocupante', critico: 'Crítico', sem: 'Sem dados',
};

export const LEGENDA_NIVEIS: Array<{ nivel: Nivel; texto: string }> = [
  { nivel: 'bom', texto: 'funcionando como deveria' },
  { nivel: 'atencao', texto: 'vale acompanhar' },
  { nivel: 'alerta', texto: 'já atrapalha quem usa' },
  { nivel: 'critico', texto: 'precisa de ação agora' },
  { nivel: 'sem', texto: 'ainda não há dados' },
];

export type Sinal = { nivel: Nivel; frase: string };

const ORDEM: Nivel[] = ['sem', 'bom', 'atencao', 'alerta', 'critico'];

/** O pior sinal da lista; "sem dados" só quando nenhum tem dado. */
export function pior(...niveis: Nivel[]): Nivel {
  return niveis.reduce<Nivel>((acc, n) => (ORDEM.indexOf(n) > ORDEM.indexOf(acc) ? n : acc), 'sem');
}

function faixa(valor: number, limites: [number, number, number]): Exclude<Nivel, 'sem'> {
  if (valor <= limites[0]) return 'bom';
  if (valor <= limites[1]) return 'atencao';
  if (valor <= limites[2]) return 'alerta';
  return 'critico';
}

export const LIMITES_LATENCIA_MS: [number, number, number] = [800, 1500, 3000];
export const MEMORIA_TOTAL_MB = 512;

/** Tempo de resposta (p95): quanto 95% das respostas levam, no máximo. */
export function sinalLatencia(p95: number | null): Sinal {
  if (p95 === null) return { nivel: 'sem', frase: 'Sem respostas para medir' };
  const nivel = faixa(p95, LIMITES_LATENCIA_MS);
  const frases = { bom: 'Respostas rápidas', atencao: 'Um pouco lento', alerta: 'Lento para quem usa', critico: 'Muito lento' };
  return { nivel, frase: frases[nivel] };
}

/** Erros do servidor (5xx): falhas nossas, não do usuário. */
export function sinalErrosServidor(erros: number, total: number): Sinal {
  if (total === 0 && erros === 0) return { nivel: 'sem', frase: 'Sem uso no período' };
  if (erros === 0) return { nivel: 'bom', frase: 'Nenhuma falha do sistema' };
  const taxa = (erros / Math.max(total, erros)) * 100;
  const nivel = taxa < 1 ? 'atencao' : taxa < 5 ? 'alerta' : 'critico';
  const frases = { atencao: 'Falhas raras', alerta: 'Falhas frequentes', critico: 'Muitas falhas' };
  return { nivel, frase: frases[nivel] };
}

/** Respostas 4xx: em geral pedido inválido, sessão expirada ou acesso negado; só preocupa em excesso. */
export function sinalErrosCliente(erros: number, total: number): Sinal {
  if (total === 0) return { nivel: 'sem', frase: 'Sem uso no período' };
  const nivel = faixa((erros / total) * 100, [10, 25, 50]);
  const frases = { bom: 'Recusas normais', atencao: 'Muitas recusas', alerta: 'Recusas demais', critico: 'Quase tudo recusado' };
  return { nivel, frase: frases[nivel] };
}

export function sinalDependencias(database: 'ok' | 'falha', redis: 'ok' | 'falha'): Sinal {
  if (database === 'falha' && redis === 'falha') return { nivel: 'critico', frase: 'Banco e Redis fora do ar' };
  if (database === 'falha') return { nivel: 'critico', frase: 'Banco de dados fora do ar' };
  if (redis === 'falha') return { nivel: 'critico', frase: 'Redis fora do ar' };
  return { nivel: 'bom', frase: 'Os dois respondendo' };
}

/** Memória usada pelo servidor, frente aos 512 MB do plano. */
export function sinalMemoria(rssMb: number): Sinal {
  const nivel = faixa((rssMb / MEMORIA_TOTAL_MB) * 100, [60, 75, 90]);
  const frases = { bom: 'Folga de memória', atencao: 'Memória enchendo', alerta: 'Pouca memória livre', critico: 'Perto de travar' };
  return { nivel, frase: frases[nivel] };
}

export function sinalEmails(usados: number, limite: number, falhas: number): Sinal {
  const pct = limite > 0 ? (usados / limite) * 100 : 0;
  const nivelCota = pct >= 100 ? 'critico' : faixa(pct, [70, 90, 99.99]);
  const nivel = (falhas > 0 ? pior(nivelCota, 'alerta') : nivelCota) as Exclude<Nivel, 'sem'>;
  if (falhas > 0 && nivel === 'alerta') return { nivel, frase: 'Houve falhas de envio' };
  const frases = { bom: 'Cota de e-mails folgada', atencao: 'Cota do dia acabando', alerta: 'Cota quase no fim', critico: 'Cota do dia esgotada' };
  return { nivel, frase: frases[nivel] };
}

export function sinalJob(ok: boolean | null): Sinal {
  if (ok === null) return { nivel: 'sem', frase: 'Ainda não rodou' };
  return ok ? { nivel: 'bom', frase: 'Rodou certo' } : { nivel: 'critico', frase: 'Falhou' };
}

/** Agendador: rodadas atrasadas indicam que os envios automáticos pararam. */
export function sinalAgendador({ habilitado, intervaloMinutos, ultimaRodada, jobsOk }: { habilitado: boolean; intervaloMinutos: number; ultimaRodada: string | null; jobsOk: Array<boolean | null> }, agora = Date.now()): Sinal {
  if (!habilitado) return { nivel: 'sem', frase: 'Desligado neste ambiente' };
  if (jobsOk.some((ok) => ok === false)) return { nivel: 'critico', frase: 'Uma tarefa falhou' };
  if (!ultimaRodada) return { nivel: 'sem', frase: 'Ainda não rodou' };
  const atrasoMin = (agora - new Date(ultimaRodada).getTime()) / 60_000;
  const nivel = faixa(atrasoMin / Math.max(1, intervaloMinutos), [2, 4, 12]);
  const frases = { bom: 'Rodando no horário', atencao: 'Um pouco atrasado', alerta: 'Atrasado', critico: 'Parado' };
  return { nivel, frase: frases[nivel] };
}

/** Erros 5xx registrados nas últimas 24 h. */
export function sinalErrosRecentes(datas: string[], agora = Date.now()): Sinal {
  const n = datas.filter((d) => agora - new Date(d).getTime() <= 86_400_000).length;
  if (n === 0) return { nivel: 'bom', frase: 'Nenhuma falha nas últimas 24 h' };
  const nivel = faixa(n, [0, 3, 10]);
  return { nivel, frase: `${n} ${n === 1 ? 'falha' : 'falhas'} nas últimas 24 h` };
}

/** Rota: junta o tempo de resposta e as falhas do servidor; a pior das duas vence. */
export function sinalRota(r: { requisicoes: number; erros5xx: number; p95: number | null }): Sinal {
  const lat = sinalLatencia(r.p95);
  const err = sinalErrosServidor(r.erros5xx, r.requisicoes);
  const nivel = pior(lat.nivel, err.nivel);
  if (nivel === 'bom') return { nivel, frase: 'Rápida e sem falhas' };
  if (nivel === 'sem') return { nivel, frase: 'Sem uso' };
  return { nivel, frase: err.nivel === nivel ? err.frase : lat.frase };
}

export const FRASE_GERAL: Record<Nivel, string> = {
  bom: 'Tudo funcionando bem',
  atencao: 'Funcionando, com pontos de atenção',
  alerta: 'Funcionando, mas com problemas',
  critico: 'Problema sério agora',
  sem: 'Ainda sem dados suficientes',
};
