import type { ComposedEmail } from '../registration/email.service';
import type { EmailDetails } from '../registration/email-layout';
import type { RelatorioInstituicao } from '../admin/relatorios/instituicao/relatorio-instituicao.regras';
import { rotuloDaSemana } from '../turma/desafios/desafios-regras';
import type { ResumoSemanalTurma } from './relatorios-email-dados';
import {
  DIAS_SEM_ATIVIDADE,
  MAX_TURMAS_NO_EMAIL,
  mesPorExtenso,
} from './relatorios-email-regras';

/**
 * Textos dos relatórios agendados (R7). Só texto puro: o layout escapa tudo no
 * HTML. Do aluno, no máximo o primeiro nome ou apelido (aviso de inatividade ao
 * professor da própria turma); o relatório da direção não cita aluno nenhum.
 */

const plural = (n: number, um: string, varios: string) =>
  `${n} ${n === 1 ? um : varios}`;

/** "Ana", "Ana e Bia", "Ana, Bia e Caio". */
function lista(nomes: string[]): string {
  if (nomes.length <= 1) return nomes.join('');
  return `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`;
}

export interface DadosSemanalProfessor {
  primeiroNome: string;
  semana: string;
  turmas: Array<ResumoSemanalTurma & { link: string }>;
  linkTurmas: string;
  linkDescadastro: string;
}

function desafioTexto(desafio: ResumoSemanalTurma['desafio']): string {
  if (!desafio) return 'Sem desafio';
  return `${desafio.batido ? 'Batido' : 'Não batido'} (${desafio.jogo})`;
}

function avisoSemAtividade(turma: ResumoSemanalTurma): string | undefined {
  if (!turma.semAtividadeTotal) return undefined;
  const extra = turma.semAtividadeTotal - turma.semAtividade.length;
  const nomes = lista([
    ...turma.semAtividade,
    ...(extra > 0 ? [plural(extra, 'outro aluno', 'outros alunos')] : []),
  ]);
  const verbo = turma.semAtividadeTotal === 1 ? 'pode' : 'podem';
  return `Sem atividade há ${DIAS_SEM_ATIVIDADE} dias ou mais: ${nomes}. Um convite para uma aula curta ou um jogo ${verbo} ajudar a retomar o ritmo.`;
}

function blocoDaTurma(turma: DadosSemanalProfessor['turmas'][number]) {
  const t = turma.tarefasVencidas;
  const items = [
    {
      label: 'Alunos ativos na semana',
      value: `${turma.ativos} de ${turma.cadastrados}`,
    },
    { label: 'Aulas concluídas', value: String(turma.aulas) },
    { label: 'Partidas de jogos', value: String(turma.partidas) },
    { label: 'Tarefas que venceram', value: String(t.tarefas) },
  ];
  if (t.tarefas)
    items.push(
      { label: 'Entregas no prazo', value: String(t.noPrazo) },
      { label: 'Entregas atrasadas', value: String(t.atrasadas) },
      { label: 'Entregas pendentes', value: String(t.pendentes) },
    );
  items.push(
    {
      label: 'Tarefas que vencem nesta semana',
      value: String(turma.tarefasDaSemana),
    },
    { label: 'Desafio da semana', value: desafioTexto(turma.desafio) },
    { label: 'Certificados novos', value: String(turma.certificados) },
  );
  const detalhes: EmailDetails = {
    title: `Turma ${turma.nome}`,
    items,
    note: avisoSemAtividade(turma),
    link: { label: 'Abrir a turma no console', url: turma.link },
  };
  return detalhes;
}

export function emailSemanalProfessor(
  dados: DadosSemanalProfessor,
): ComposedEmail {
  const rotulo = rotuloDaSemana(dados.semana);
  const turmas = dados.turmas.slice(0, MAX_TURMAS_NO_EMAIL);
  const restantes = dados.turmas.length - turmas.length;
  const uma = dados.turmas.length === 1 ? dados.turmas[0] : null;
  const vencem = dados.turmas.reduce((s, t) => s + t.tarefasDaSemana, 0);
  const paragraphs = [
    `Olá, ${dados.primeiroNome}! Este é o resumo da semana de ${rotulo} ${uma ? `na turma ${uma.nome}` : `nas suas ${dados.turmas.length} turmas`} na SecurePlay.`,
  ];
  if (vencem)
    paragraphs.push(
      `Nesta semana, ${plural(vencem, 'tarefa vence', 'tarefas vencem')}. Vale lembrar a turma.`,
    );
  if (restantes > 0)
    paragraphs.push(
      `${plural(restantes, 'outra turma está', 'outras turmas estão')} no console.`,
    );
  const blocos = turmas.map(blocoDaTurma);
  const linkPrincipal = uma ? uma.link : dados.linkTurmas;
  return {
    subject: `Semana ${uma ? `da turma ${uma.nome}` : 'das suas turmas'} na SecurePlay (${rotulo})`,
    text: [
      ...paragraphs,
      ...blocos.map((b) =>
        [
          b.title,
          ...b.items.map((item) => `${item.label}: ${item.value}`),
          ...(b.note ? [b.note] : []),
          `Abrir a turma: ${b.link!.url}`,
        ].join('\n'),
      ),
      `Minhas turmas: ${dados.linkTurmas}`,
      `Não quer mais receber este resumo? ${dados.linkDescadastro}`,
    ].join('\n\n'),
    content: {
      preheader: `Alunos ativos, aulas, tarefas e desafio da semana de ${rotulo}.`,
      eyebrow: `Resumo semanal · ${rotulo}`,
      title: uma
        ? 'Veja como foi a semana da turma'
        : 'Veja como foi a semana das suas',
      highlight: uma ? `${uma.nome}.` : 'turmas.',
      paragraphs,
      action: {
        label: uma ? 'Abrir a turma' : 'Abrir minhas turmas',
        url: linkPrincipal,
      },
      sections: blocos,
      safetyTitle: 'Cuidado com os dados',
      safety:
        'Este resumo é só para você e cita alunos apenas pelo primeiro nome. Evite encaminhá-lo para fora da escola.',
      footer:
        'Você recebe este resumo porque acompanha turmas na SecurePlay. Dá para desligar em Minha conta, no console.',
      unsubscribe: {
        label: 'Não quero mais receber este resumo.',
        url: dados.linkDescadastro,
      },
    },
  };
}

export interface DadosMensalEscola {
  primeiroNome: string;
  mes: string;
  relatorio: RelatorioInstituicao;
  linkRelatorio: string;
  linkDescadastro: string;
}

/** Até 15 turmas no e-mail; o restante fica no relatório completo do console. */
export const MAX_TURMAS_NO_MENSAL = 15;

export function emailMensalEscola(dados: DadosMensalEscola): ComposedEmail {
  const { relatorio } = dados;
  const r = relatorio.resumo;
  const extenso = mesPorExtenso(dados.mes);
  const escola = relatorio.empresa.nome || 'sua escola';
  const paragraphs = [
    `Olá, ${dados.primeiroNome}! Este é o resumo de ${extenso} na SecurePlay para ${escola}: indicadores gerais e a comparação entre turmas, sem dados individuais de alunos.`,
    r.alunosCadastrados
      ? `${r.alunosAtivos} de ${plural(r.alunosCadastrados, 'aluno teve', 'alunos tiveram')} atividade no mês (${r.engajamento}%).`
      : 'Ainda não há alunos com acesso ativo na escola.',
  ];
  const totalDesafios = r.desafios.batidos + r.desafios.naoBatidos;
  const geral: EmailDetails = {
    title: 'Indicadores do mês',
    items: [
      {
        label: 'Alunos ativos',
        value: `${r.alunosAtivos} de ${r.alunosCadastrados} (${r.engajamento}%)`,
      },
      { label: 'Aulas concluídas', value: String(r.aulas) },
      { label: 'Módulos concluídos', value: String(r.modulos) },
      { label: 'Partidas de jogos', value: String(r.partidas) },
      { label: 'Certificados emitidos', value: String(r.certificados) },
      {
        label: 'Acerto médio nos quizzes',
        value: r.acertoQuiz === null ? 'Sem quiz' : `${r.acertoQuiz}%`,
      },
      {
        label: 'Entregas de tarefas no prazo',
        value: String(r.tarefas.noPrazo),
      },
      { label: 'Entregas atrasadas', value: String(r.tarefas.atrasadas) },
      { label: 'Entregas pendentes', value: String(r.tarefas.pendentes) },
      {
        label: 'Desafios da semana batidos',
        value: totalDesafios
          ? `${r.desafios.batidos} de ${totalDesafios}`
          : 'Sem desafio',
      },
    ],
  };
  const turmas = relatorio.turmas.slice(0, MAX_TURMAS_NO_MENSAL);
  const restantes = relatorio.turmas.length - turmas.length;
  const notas = [
    restantes > 0
      ? `${plural(restantes, 'outra turma está', 'outras turmas estão')} no relatório completo.`
      : null,
    relatorio.alunosSemTurma
      ? `${plural(relatorio.alunosSemTurma, 'aluno ainda está', 'alunos ainda estão')} sem turma.`
      : null,
  ].filter((n): n is string => Boolean(n));
  const porTurma: EmailDetails = {
    title: 'Por turma',
    items: turmas.length
      ? turmas.map((t) => ({
          label: t.nome,
          value: `${t.alunosAtivos}/${t.alunosCadastrados} ativos · ${plural(t.aulas, 'aula', 'aulas')} · ${plural(t.partidas, 'partida', 'partidas')}`,
        }))
      : [{ label: 'Turmas ativas', value: 'Nenhuma' }],
    note: notas.length ? notas.join(' ') : undefined,
  };
  return {
    subject: `Relatório de ${extenso} na SecurePlay`,
    text: [
      ...paragraphs,
      [geral.title, ...geral.items.map((i) => `${i.label}: ${i.value}`)].join(
        '\n',
      ),
      [
        porTurma.title,
        ...porTurma.items.map((i) => `${i.label}: ${i.value}`),
        ...(porTurma.note ? [porTurma.note] : []),
      ].join('\n'),
      `Relatório da escola: ${dados.linkRelatorio}`,
      `Não quer mais receber este relatório? ${dados.linkDescadastro}`,
    ].join('\n\n'),
    content: {
      preheader: `Indicadores de ${extenso} e a comparação entre turmas.`,
      eyebrow: `Relatório mensal · ${extenso}`,
      title: 'Veja como foi o mês de',
      highlight: `${extenso.split(' ')[0]}.`,
      paragraphs,
      action: { label: 'Abrir relatório da escola', url: dados.linkRelatorio },
      sections: [geral, porTurma],
      safetyTitle: 'Cuidado com os dados',
      safety:
        'Os números são agregados por escola e turma, sem dados individuais de alunos. O relatório completo fica no console, com login.',
      footer:
        'Você recebe este relatório porque administra a escola na SecurePlay. Dá para desligar em Minha conta, no console.',
      unsubscribe: {
        label: 'Não quero mais receber este relatório.',
        url: dados.linkDescadastro,
      },
    },
  };
}
