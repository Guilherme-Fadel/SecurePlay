import type { ComposedEmail } from '../registration/email.service';
import type { EmailDetails } from '../registration/email-layout';
import { rotuloDaSemana } from '../turma/desafios/desafios-regras';
import { CONFIRMACAO_DIAS, RELATORIO_DIAS } from './responsaveis-regras';
import type { ResumoDoPeriodo } from './responsaveis-dados';

/**
 * Textos dos e-mails para responsáveis. Só texto puro: o layout escapa tudo no
 * HTML. Do aluno vai só o primeiro nome (ou apelido), nunca o nome completo.
 */

const RODAPE_CONFIRMACAO =
  'Você recebeu este e-mail porque a escola informou este endereço na SecurePlay.';
const RODAPE_RESUMO =
  'Você recebe este resumo porque confirmou o cadastro feito pela escola na SecurePlay.';

export interface DadosConfirmacao {
  primeiroNome: string;
  escola: string | null;
  linkConfirmar: string;
  linkDescadastro: string;
}

export function emailConfirmacao(dados: DadosConfirmacao): ComposedEmail {
  const { primeiroNome, linkConfirmar, linkDescadastro } = dados;
  const escola = dados.escola ? `A escola ${dados.escola}` : 'A escola';
  const subject = `Confirme os resumos de ${primeiroNome} na SecurePlay`;
  const validade = `O link vale por ${CONFIRMACAO_DIAS} dias e só pode ser usado uma vez.`;
  const paragraphs = [
    `${escola} cadastrou este e-mail como responsável por ${primeiroNome} na SecurePlay, a plataforma de educação em segurança digital usada pela escola, com aulas curtas e jogos.`,
    'Se você confirmar, vai receber toda segunda-feira um resumo da semana (aulas concluídas, jogos, XP, tarefas da turma, medalhas e certificados) com um link para o relatório completo. Este e-mail é usado só para isso.',
    'Sem a confirmação, nada é enviado. Você pode cancelar quando quiser pelo link no fim de cada e-mail.',
  ];
  return {
    subject,
    text: [
      ...paragraphs,
      `Confirmar: ${linkConfirmar}`,
      validade,
      `Não quer receber? ${linkDescadastro}`,
    ].join('\n\n'),
    content: {
      preheader: `Confirme para receber o resumo semanal de ${primeiroNome}.`,
      eyebrow: 'Comunicação com a família',
      title: 'Acompanhe a jornada de',
      highlight: `${primeiroNome}.`,
      paragraphs,
      action: { label: 'Confirmar e receber', url: linkConfirmar },
      note: validade,
      showFallbackLink: true,
      safety:
        'Não conhece esta escola ou este aluno? Ignore este e-mail: sem a confirmação, você não recebe nada.',
      footer: RODAPE_CONFIRMACAO,
      unsubscribe: { label: 'Não quero receber.', url: linkDescadastro },
    },
  };
}

export interface DadosResumo {
  primeiroNome: string;
  escola: string | null;
  turma: string | null;
  semana: string;
  resumo: ResumoDoPeriodo;
  linkRelatorio: string;
  linkDescadastro: string;
}

const plural = (n: number, um: string, varios: string) =>
  `${n} ${n === 1 ? um : varios}`;

function detalhes(resumo: ResumoDoPeriodo, comTurma: boolean): EmailDetails {
  const items = [
    { label: 'Aulas concluídas', value: String(resumo.aulas_concluidas) },
    { label: 'Partidas de jogos', value: String(resumo.jogos_jogados) },
    { label: 'XP ganho', value: String(resumo.xp_ganho) },
  ];
  if (comTurma)
    items.push(
      { label: 'Tarefas feitas', value: String(resumo.tarefas_feitas) },
      { label: 'Tarefas atrasadas', value: String(resumo.tarefas_atrasadas) },
    );
  items.push({
    label: 'Certificados novos',
    value: String(resumo.certificados_novos.length),
  });
  return { title: 'Na semana', items };
}

export function emailResumo(dados: DadosResumo): ComposedEmail {
  const { primeiroNome, resumo, linkRelatorio, linkDescadastro } = dados;
  const rotulo = rotuloDaSemana(dados.semana);
  const onde = [dados.escola, dados.turma ? `turma ${dados.turma}` : null]
    .filter(Boolean)
    .join(', ');
  const paragraphs = [
    `Este é o resumo de ${primeiroNome} na SecurePlay${onde ? ` (${onde})` : ''} na semana de ${rotulo}.`,
  ];
  const semAtividade =
    !resumo.aulas_concluidas &&
    !resumo.jogos_jogados &&
    !resumo.tarefas_feitas &&
    !resumo.certificados_novos.length;
  if (semAtividade)
    paragraphs.push(
      'Nesta semana não houve atividade registrada. Que tal combinar um tempinho para uma aula ou um jogo?',
    );
  if (resumo.medalha_desafio)
    paragraphs.push(
      `A turma conquistou a medalha do desafio da semana no jogo ${resumo.medalha_desafio}.`,
    );
  if (resumo.certificados_novos.length)
    paragraphs.push(
      `${plural(resumo.certificados_novos.length, 'certificado novo', 'certificados novos')}: ${resumo.certificados_novos.join(', ')}.`,
    );
  if (resumo.tarefas_atrasadas)
    paragraphs.push(
      `${plural(resumo.tarefas_atrasadas, 'tarefa ficou', 'tarefas ficaram')} para trás. O relatório mostra quais são.`,
    );
  const validade = `O link do relatório vale por ${RELATORIO_DIAS} dias. Não encaminhe este e-mail: o link mostra o progresso de ${primeiroNome}.`;
  const tabela = detalhes(resumo, dados.turma !== null);
  return {
    subject: `Semana de ${primeiroNome} na SecurePlay (${rotulo})`,
    text: [
      ...paragraphs,
      tabela.items.map((item) => `${item.label}: ${item.value}`).join('\n'),
      `Relatório completo: ${linkRelatorio}`,
      validade,
      `Cancelar os resumos: ${linkDescadastro}`,
    ].join('\n\n'),
    content: {
      preheader: `Aulas, jogos, tarefas e conquistas de ${primeiroNome} na semana de ${rotulo}.`,
      eyebrow: `Resumo da semana · ${rotulo}`,
      title: 'Veja como foi a semana de',
      highlight: `${primeiroNome}.`,
      paragraphs,
      action: { label: 'Ver relatório', url: linkRelatorio },
      note: validade,
      details: tabela,
      safety:
        'Desconfie de mensagens que peçam dados da criança ou pagamentos em nome da escola.',
      footer: RODAPE_RESUMO,
      unsubscribe: { label: 'Cancelar os resumos.', url: linkDescadastro },
    },
  };
}
