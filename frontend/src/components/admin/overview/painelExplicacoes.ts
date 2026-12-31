/** Como cada número do painel é calculado. Espelha o backend em `backend/src/admin/painel/`. */
export interface Explicacao { para: string; dados: string; calculo: string }

const ATIVO = 'Aluno ativo: aluno com acesso liberado que tem ao menos uma aula concluída, missão diária, quiz de aula, módulo concluído ou partida de jogo registrada no período. O bônus de sequência (check-in) não conta sozinho.';
const PERIODO = 'Período: dias de calendário no horário de Brasília, de 00:00 do primeiro dia até agora (hoje ainda está em andamento). O período anterior tem o mesmo número de dias, logo antes.';
const VARIACAO = 'Variação: (atual − anterior) ÷ anterior × 100, arredondada. Sem registros no período anterior, a porcentagem não é mostrada.';

export const EXPLICACOES = {
  participacao: {
    para: 'Mostrar quantos alunos da base usaram a plataforma no período escolhido.',
    dados: `Contas com perfil de aluno e acesso ativo; registros de conclusão das atividades. ${ATIVO}`,
    calculo: `Alunos ativos no período ÷ alunos com acesso × 100, arredondado. ${PERIODO}`,
  },
  alunosAtivos: {
    para: 'Medir o alcance: quantas pessoas diferentes participaram, não quantas atividades fizeram.',
    dados: ATIVO,
    calculo: `Contagem de alunos distintos no período; cada aluno conta uma vez, mesmo com várias atividades. ${VARIACAO}`,
  },
  aulas: {
    para: 'Acompanhar o volume de aprendizagem das aulas.',
    dados: 'Progresso de aula dos alunos com acesso ativo, marcado como concluído e com data de conclusão dentro do período.',
    calculo: `Soma das conclusões. Cada par aluno + aula conta uma vez; rever uma aula já concluída não soma de novo. ${VARIACAO}`,
  },
  missoes: {
    para: 'Ver a adesão às missões diárias, que puxam o hábito de voltar todo dia.',
    dados: 'Conclusões de missão diária registradas para alunos com acesso ativo.',
    calculo: `Soma das missões concluídas no período. ${VARIACAO}`,
  },
  partidas: {
    para: 'Medir o uso dos jogos de prática.',
    dados: 'Partidas concluídas e corrigidas pelo servidor: Quiz Relâmpago, Detetives de Mensagens e Escudos dos Segredos. Palavra Secreta roda só no navegador e não entra.',
    calculo: `Soma das partidas concluídas no período. ${VARIACAO}`,
  },
  xp: {
    para: 'Resumir o esforço total em uma única medida.',
    dados: 'XP gravado em cada conclusão: aulas, quizzes, missões, partidas, módulos e bônus de sequência.',
    calculo: `Soma do XP das conclusões do período. ${VARIACAO}`,
  },
  atividade: {
    para: 'Ver o ritmo da semana ou do mês e identificar dias sem uso.',
    dados: 'As mesmas fontes de Aulas concluídas, Missões diárias e Partidas de jogos, agrupadas pelo dia da conclusão no horário de Brasília.',
    calculo: 'Cada barra empilha aulas + missões + partidas do dia. A altura é proporcional ao maior dia do período. "Alunos ativos" no detalhe conta alunos distintos naquele dia.',
  },
  engajamento: {
    para: 'Separar quem está em dia de quem precisa de incentivo.',
    dados: 'Última atividade de cada aluno com acesso: a data mais recente entre conclusões (sem check-in), conclusão de aula e último acesso a uma aula. Não depende do período escolhido.',
    calculo: 'Ativos na semana: última atividade nos últimos 7 dias. Ativos no mês: entre 7 e 30 dias. Parados: há mais de 30 dias. Nunca participaram: nenhum registro. Porcentagem: faixa ÷ alunos com acesso × 100.',
  },
  modulos: {
    para: 'Mostrar até onde a turma chegou em cada módulo da trilha.',
    dados: 'Módulos ativos com aulas ativas e as aulas concluídas pelos alunos com acesso. É o acumulado de todo o histórico, não só do período.',
    calculo: 'Concluíram: alunos com todas as aulas ativas do módulo concluídas. Em andamento: ao menos uma aula concluída, mas não todas. Porcentagem: concluíram ÷ alunos com acesso × 100.',
  },
  pendencias: {
    para: 'Reunir o que depende de uma ação da gestão.',
    dados: 'Apelidos aguardando aprovação; convites não revogados, dentro da validade e com usos restantes; vínculos de turma; contas com acesso desativado (todos os perfis).',
    calculo: 'Contagens simples. "Convites vencendo" são os convites disponíveis que expiram nos próximos 7 dias. O número fica em laranja quando o item pede ação (apelidos, convites vencendo, alunos sem turma).',
  },
  turmas: {
    para: 'Comparar a participação entre as turmas.',
    dados: 'Turmas ativas da instituição e seus alunos com acesso ativo.',
    calculo: `Ativos: alunos da turma com atividade no período. Porcentagem: ativos ÷ alunos da turma × 100. Aulas: aulas concluídas no período pelos alunos da turma. ${ATIVO}`,
  },
  acompanhar: {
    para: 'Apontar quem pode estar se afastando, para um contato direto.',
    dados: 'Última atividade de cada aluno com acesso, como em Engajamento dos alunos.',
    calculo: 'Entram alunos sem atividade há 14 dias ou mais e os que nunca participaram. Ordem: quem tem a última atividade mais antiga primeiro, depois quem nunca participou. Mostra até 6.',
  },
  destaques: {
    para: 'Reconhecer quem mais se dedicou no período.',
    dados: 'XP gravado nas conclusões de cada aluno com acesso dentro do período.',
    calculo: 'Soma do XP por aluno; mostra os 5 maiores. Em empate, vem primeiro o cadastro mais antigo.',
  },
  jogos: {
    para: 'Saber quais jogos atraem mais os alunos.',
    dados: 'Partidas concluídas no período, como em Partidas de jogos.',
    calculo: 'Partidas: total por jogo. Alunos: quantos alunos diferentes jogaram. A barra é proporcional ao jogo mais jogado.',
  },
  instituicoes: {
    para: 'Comparar a participação entre as instituições da plataforma.',
    dados: 'Alunos com acesso ativo de cada instituição e suas conclusões (sem check-in) e aulas concluídas.',
    calculo: 'Ativos na semana: alunos com atividade nos últimos 7 dias. Porcentagem: ativos ÷ alunos × 100. Ordena por ativos e mostra as 8 primeiras.',
  },
  relatorioParticipacao: {
    para: 'Acompanhar mês a mês quanto da base de alunos usou a plataforma.',
    dados: `Alunos ativos: ${ATIVO.replace('no período', 'no mês')} Cadastrados: alunos com acesso ativo hoje cuja conta já existia no fim do mês.`,
    calculo: 'Engajamento do mês: alunos ativos ÷ cadastrados × 100, arredondado. Meses de calendário no horário de Brasília; o mês atual ainda está em andamento.',
  },
  relatorioAtividades: {
    para: 'Ver o volume de aprendizagem e de prática ao longo dos meses.',
    dados: 'Aulas concluídas e partidas de jogos concluídas pelos alunos com acesso ativo, pelo mês da conclusão no horário de Brasília.',
    calculo: 'Cada coluna empilha aulas + partidas do mês. A altura é proporcional ao maior mês do período.',
  },
  relatorioTarefas: {
    para: 'Medir se as tarefas com prazo dadas pelos professores estão sendo feitas.',
    dados: 'Tarefas abertas das turmas da escola com prazo já vencido dentro do período, e os alunos atuais de cada turma. Tarefas canceladas ou com prazo ainda por vir não entram.',
    calculo: 'Cada aluno conta uma vez por tarefa, com a mesma regra do acompanhamento do professor: no prazo (feita até o prazo, inclusive aula concluída antes da tarefa), com atraso (feita depois) ou pendente (ainda não feita).',
  },
  relatorioDesafios: {
    para: 'Ver quantos desafios da semana as turmas conseguiram bater.',
    dados: 'Desafios da semana já encerrados das turmas da escola, pela segunda-feira da semana dentro do período. Desafios cancelados ou em andamento não entram.',
    calculo: 'Batidos: a turma chegou à meta de partidas até domingo. Não batidos: a semana terminou sem chegar à meta.',
  },
  relatorioTurmas: {
    para: 'Comparar as turmas ativas da escola no período escolhido, sem expor nenhum aluno.',
    dados: 'Turmas ativas e os alunos com acesso ativo que estão nelas hoje; toda a atividade do período desses alunos conta para a turma atual.',
    calculo: 'Engajamento: alunos da turma com atividade no período ÷ alunos da turma × 100. XP médio: XP somado ÷ alunos ativos. Acerto nos quizzes: média das notas dos quizzes de aula feitos no período. Tarefas: no prazo · com atraso · pendentes.',
  },
  saudeRequisicoes: {
    para: 'Ver o volume de requisições da API e quantas terminaram em erro.',
    dados: 'Contadores somados em memória a cada resposta e gravados no Redis a cada 30 s, por minuto e por hora (guardados por 48 h). Só a rota normalizada (padrão com :id), nunca a URL, ids, tokens ou quem chamou. Preflight e /health ficam de fora.',
    calculo: 'Requisições: respostas no intervalo. Recusadas: pedidos que a plataforma negou, como senha errada ou sessão expirada (códigos 4xx). Falhas do sistema: erros nossos (códigos 5xx). Pedidos a endereços que não existem, quase sempre robôs varrendo a API, ficam fora de todos os números, tempos e gráficos; só a quantidade aparece à parte. Se a API reiniciar ou o Redis falhar, perde-se no máximo o lote de 30 s em andamento.',
  },
  saudeLatencia: {
    para: 'Acompanhar o tempo de resposta sentido por quem usa a plataforma.',
    dados: 'Duração de cada resposta medida pelo servidor, contada em faixas estreitas, mais a soma e a maior duração exatas. Não inclui a internet de quem usa nem pedidos de robôs.',
    calculo: 'Tempo comum: metade das respostas fica pronta até esse tempo. Demoradas: só 1 em cada 20 respostas passa desse tempo; aparece a partir de 20 requisições, porque com menos uma única resposta lenta distorce o número. A cor segue o tempo comum: até 0,8 s é bom, até 1,5 s é para acompanhar, até 3 s precisa de cuidado e acima disso é urgente. Se só as demoradas são lentas, a rota fica para acompanhar. No sistema todo, poucas rotas lentas são citadas pelo nome e não mudam a cor; ela só muda quando as rotas lentas somam um quarto do uso.',
  },
  saudeEmails: {
    para: 'Ver o consumo do orçamento diário de e-mails do provedor e o que ficou de fora.',
    dados: 'Contadores do dia (horário de Brasília) no Redis, por tipo e resultado. Sem destinatário, assunto ou resposta do provedor.',
    calculo: 'Transacionais usam o orçamento até o limite total. Resumos e relatórios só até o limite menos a reserva dos transacionais. Sem cota: e-mail adiado porque a categoria já tinha chegado ao teto do dia.',
  },
} satisfies Record<string, Explicacao>;

export type ChaveExplicacao = keyof typeof EXPLICACOES;
