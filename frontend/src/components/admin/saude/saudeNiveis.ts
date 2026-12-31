/**
 * Faixas de cor da Saúde do sistema, para quem não é técnico: cada número vira um sinal
 * (verde, amarelo, laranja, vermelho ou cinza) com uma frase curta do que ele quer dizer.
 * As faixas valem para o plano atual (Render free com 512 MB e banco na nuvem).
 */
export type Nivel = 'bom' | 'atencao' | 'alerta' | 'critico' | 'sem';

export const NOME_NIVEL: Record<Nivel, string> = {
  bom: 'Bom', atencao: 'Acompanhar', alerta: 'Precisa de cuidado', critico: 'Urgente', sem: 'Sem avaliação',
};

export const LEGENDA_NIVEIS: Array<{ nivel: Nivel; texto: string }> = [
  { nivel: 'bom', texto: 'funcionando como deveria' },
  { nivel: 'atencao', texto: 'nada urgente, só observar' },
  { nivel: 'alerta', texto: 'pode ser sentido por quem usa' },
  { nivel: 'critico', texto: 'falha ou lentidão geral, agir agora' },
  { nivel: 'sem', texto: 'sem uso suficiente para avaliar' },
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
/** Abaixo disso, "95% das respostas" é só a mais lenta de todas: não serve para julgar. */
export const MINIMO_PARA_P95 = 20;
/** Com menos requisições do que isso, a rota aparece sem cor de alerta. */
export const MINIMO_PARA_JULGAR = 5;
/** Ida e volta até o banco ou o Redis acima disso (ms) já pesa em quem usa. */
export const LIMITE_IDA_E_VOLTA_MS = 150;

export type TemposDaRota = { requisicoes: number; p50: number | null; p95: number | null };

/** Tempo em segundos, como se fala: "0,25 s", "3,2 s". */
export function formatarTempo(valorMs: number | null): string {
  if (valorMs === null) return '—';
  const segundos = Math.max(valorMs / 1000, 0.01);
  return `${segundos.toLocaleString('pt-BR', { maximumFractionDigits: segundos < 0.995 ? 2 : 1 })} s`;
}

/** Faixa de um tempo de resposta, em ms. */
export function sinalLatencia(valorMs: number | null): Sinal {
  if (valorMs === null) return { nivel: 'sem', frase: 'Sem respostas para medir' };
  const nivel = faixa(valorMs, LIMITES_LATENCIA_MS);
  const frases = { bom: 'Respostas rápidas', atencao: 'Um pouco lento', alerta: 'Lento', critico: 'Muito lento' };
  return { nivel, frase: frases[nivel] };
}

/** Erros do servidor (5xx): falhas nossas, não do usuário. */
export function sinalErrosServidor(erros: number, total: number): Sinal {
  if (total === 0 && erros === 0) return { nivel: 'sem', frase: 'Sem uso no período' };
  if (erros === 0) return { nivel: 'bom', frase: 'Nenhuma falha do sistema' };
  // Uma ou duas falhas são casos isolados, mesmo que a rota tenha pouco uso.
  if (erros < 3) return { nivel: 'atencao', frase: erros === 1 ? 'Uma falha isolada' : 'Duas falhas isoladas' };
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

export function sinalDependencias(database: 'ok' | 'falha', redis: 'ok' | 'falha', latencia?: { database: number | null; redis: number | null }): Sinal {
  if (database === 'falha' && redis === 'falha') return { nivel: 'critico', frase: 'Banco e Redis fora do ar' };
  if (database === 'falha') return { nivel: 'critico', frase: 'Banco de dados fora do ar' };
  if (redis === 'falha') return { nivel: 'critico', frase: 'Redis fora do ar' };
  const longe = [(latencia?.database ?? 0) > LIMITE_IDA_E_VOLTA_MS && 'Banco', (latencia?.redis ?? 0) > LIMITE_IDA_E_VOLTA_MS && 'Redis'].filter(Boolean);
  if (longe.length) return { nivel: 'atencao', frase: `${longe.join(' e ')} demorando para responder` };
  return { nivel: 'bom', frase: 'Os dois respondendo' };
}

/** Memória usada pelo servidor, frente aos 512 MB do plano. */
export function sinalMemoria(rssMb: number): Sinal {
  const nivel = faixa((rssMb / MEMORIA_TOTAL_MB) * 100, [60, 75, 90]);
  const frases = { bom: 'Folga de memória', atencao: 'Memória enchendo', alerta: 'Pouca memória livre', critico: 'Memória quase esgotada' };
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

/**
 * Tempo de uma rota. A cor segue o tempo comum (p50); as demoradas (p95), a partir de 20
 * requisições, só pedem para acompanhar. Com menos de 5 requisições não há o que julgar.
 */
export function sinalTempoDaRota(r: TemposDaRota): Sinal {
  if (r.requisicoes < MINIMO_PARA_JULGAR || r.p50 === null) return { nivel: 'sem', frase: 'Pouco uso para avaliar' };
  const comum = sinalLatencia(r.p50);
  if (comum.nivel === 'bom' && r.requisicoes >= MINIMO_PARA_P95 && (r.p95 ?? 0) > LIMITES_LATENCIA_MS[1]) return { nivel: 'atencao', frase: 'Rápida, às vezes demora' };
  return comum;
}

/** Rotas com uso suficiente para avaliar cujo tempo não está bom, da mais lenta para a menos lenta. */
export function rotasLentas<T extends TemposDaRota>(rotas: T[]): T[] {
  return rotas
    .filter((r) => !['bom', 'sem'].includes(sinalTempoDaRota(r).nivel))
    .sort((a, b) => ORDEM.indexOf(sinalTempoDaRota(b).nivel) - ORDEM.indexOf(sinalTempoDaRota(a).nivel) || (b.p95 ?? 0) - (a.p95 ?? 0));
}

/**
 * Tempo do sistema todo: vale o tempo comum. Poucas rotas lentas não mudam a cor geral;
 * só quando as de tempo comum lento somam um quarto do uso ou mais.
 */
export function sinalTempoGeral(total: TemposDaRota, rotas: TemposDaRota[]): Sinal {
  if (total.requisicoes < MINIMO_PARA_JULGAR || total.p50 === null) return { nivel: 'sem', frase: 'Pouco uso para avaliar' };
  const comum = sinalLatencia(total.p50);
  if (comum.nivel !== 'bom') return comum;
  const usoLento = rotas.filter((r) => r.requisicoes >= MINIMO_PARA_JULGAR && (r.p50 ?? 0) > LIMITES_LATENCIA_MS[0]).reduce((n, r) => n + r.requisicoes, 0);
  return usoLento / total.requisicoes >= 0.25 ? { nivel: 'atencao', frase: 'Parte do sistema está lenta' } : comum;
}

/** Rota: junta o tempo de resposta e as falhas do servidor; a pior das duas vence. */
export function sinalRota(r: TemposDaRota & { erros5xx: number }): Sinal {
  const lat = sinalTempoDaRota(r);
  const err = sinalErrosServidor(r.erros5xx, r.requisicoes);
  const nivel = pior(lat.nivel, err.nivel);
  if (lat.nivel === 'sem' && err.nivel === 'bom') return lat;
  if (nivel === 'bom') return { nivel, frase: 'Rápida e sem falhas' };
    return { nivel, frase: err.nivel === nivel ? err.frase : lat.frase };
}

export const FRASE_GERAL: Record<Nivel, string> = {
  bom: 'Tudo funcionando bem',
  atencao: 'Funcionando, com itens para acompanhar',
  alerta: 'No ar, com um ponto que precisa de cuidado',
  critico: 'Há um problema que precisa de ação',
  sem: 'Ainda sem dados suficientes',
};
