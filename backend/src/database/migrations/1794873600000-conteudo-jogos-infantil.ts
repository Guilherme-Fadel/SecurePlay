import { MigrationInterface, QueryRunner } from 'typeorm';

type Amostra = {
  kind: 'email' | 'site' | 'message';
  content: Record<string, string>;
  phishing: boolean;
  signals: string[];
  explanation: string;
  difficulty: 'iniciante' | 'intermediario';
};
type Item = {
  label: string;
  level: 'publico' | 'interno' | 'confidencial' | 'secreto';
  explanation: string;
};
type Pergunta = {
  challenge: number;
  text: string;
  options: string[];
  correct: number;
  explanation: string;
  order: number;
};

const AMOSTRAS: Amostra[] = [
  {
    kind: 'message',
    phishing: true,
    signals: ['reward', 'url'],
    difficulty: 'iniciante',
    content: {
      sender: 'Super Skins Grátis',
      url: 'http://skins-gratis-ja.example/pegar',
      body: 'Parabéns! Você ganhou 5.000 moedas no seu jogo favorito. Clique agora para pegar!',
    },
    explanation:
      'Prêmio que você não pediu e um link estranho são sinais de golpe. Quem dá moedas grátis quer, na verdade, a sua senha.',
  },
  {
    kind: 'message',
    phishing: true,
    signals: ['sender', 'urgency'],
    difficulty: 'iniciante',
    content: {
      sender: 'Suporte do Jogo',
      body: 'Sua conta será apagada em 1 hora! Responda com a sua senha para salvar.',
    },
    explanation:
      'Ninguém sério pede a sua senha, e a pressa serve para você não pensar. Conte para um adulto.',
  },
  {
    kind: 'email',
    phishing: true,
    signals: ['sender', 'url', 'urgency'],
    difficulty: 'iniciante',
    content: {
      sender: 'seguranca@escolla-online.example',
      subject: 'Sua matrícula será cancelada',
      url: 'http://escolla-online.example/confirmar',
      body: 'Confirme os dados do seu filho hoje ou a matrícula será cancelada.',
    },
    explanation:
      'O nome da escola está escrito errado (escolla) e a mensagem faz pressão. Confirme sempre pelos canais oficiais da escola.',
  },
  {
    kind: 'site',
    phishing: true,
    signals: ['url'],
    difficulty: 'iniciante',
    content: {
      url: 'https://login-videos-kids.example',
      body: 'Para assistir, digite seu e-mail e a senha da sua conta de jogos.',
    },
    explanation:
      'Um site de vídeos não precisa da senha de outra conta. Nunca digite senhas em lugares que você não conhece.',
  },
  {
    kind: 'message',
    phishing: true,
    signals: ['sender', 'reward'],
    difficulty: 'iniciante',
    content: {
      sender: 'Amigo novo',
      body: 'Oi! Sou do seu time. Me passa o código que chegou no seu celular que eu te dou um item raro?',
    },
    explanation:
      'O código que chega no celular é secreto: ele abre a sua conta. Quem pede esse código quer entrar no seu lugar.',
  },
  {
    kind: 'email',
    phishing: true,
    signals: ['reward', 'url'],
    difficulty: 'intermediario',
    content: {
      sender: 'sorteio@loja-premios.example',
      subject: 'Você foi sorteado!',
      url: 'http://bit.ly/seu-premio-agora',
      body: 'Você ganhou um tablet. Informe o endereço da sua casa e o CPF do responsável para receber.',
    },
    explanation:
      'Sorteio em que você nunca entrou, link encurtado que esconde o destino e pedido de dados da família: tudo sinal de golpe.',
  },
  {
    kind: 'site',
    phishing: true,
    signals: ['url', 'spelling'],
    difficulty: 'intermediario',
    content: {
      url: 'https://mine-craftt-gratis.example',
      body: 'Baixe o jogo completo de graça. Clique em "Instalar" e aceite tudo.',
    },
    explanation:
      'O nome do jogo está escrito errado e o site pede para instalar sem avisar um adulto. Baixe jogos só nas lojas oficiais.',
  },
  {
    kind: 'message',
    phishing: true,
    signals: ['urgency', 'url'],
    difficulty: 'intermediario',
    content: {
      sender: 'Banco Seguro',
      url: 'http://banco-seguro-cartao.example',
      body: 'Seu cartão foi bloqueado! Acesse agora o link para desbloquear.',
    },
    explanation:
      'Mensagem com pressa e link para "desbloquear". Para saber de verdade, o responsável liga para o número que está no cartão.',
  },
  {
    kind: 'message',
    phishing: false,
    signals: [],
    difficulty: 'iniciante',
    content: {
      sender: 'Professora Ana (escola)',
      body: 'Lembrete: amanhã é dia de levar a atividade de ciências. Boa tarde, turma!',
    },
    explanation:
      'Mensagem da professora, sem link, sem pedir dados e sem pressa. É segura.',
  },
  {
    kind: 'email',
    phishing: false,
    signals: [],
    difficulty: 'iniciante',
    content: {
      sender: 'no-reply@secureplaybr.com',
      subject: 'Bem-vindo à SecurePlay',
      body: 'Sua conta foi criada. Se não foi você, ignore este e-mail.',
    },
    explanation:
      'Aviso do site oficial, que não pede senha nem dados e não faz pressão.',
  },
  {
    kind: 'message',
    phishing: false,
    signals: [],
    difficulty: 'iniciante',
    content: {
      sender: 'Vovó',
      body: 'Neto querido, passei na sua escola e deixei seu lanche na portaria. Beijos!',
    },
    explanation:
      'Mensagem de alguém que você conhece, falando de algo normal, sem pedir nada estranho.',
  },
  {
    kind: 'site',
    phishing: false,
    signals: [],
    difficulty: 'iniciante',
    content: {
      url: 'https://secureplaybr.com',
      body: 'Página inicial com as missões, sem pedir dados pessoais além do seu acesso.',
    },
    explanation:
      'O endereço é o oficial e a página só pede o acesso que você já usa.',
  },
  {
    kind: 'email',
    phishing: false,
    signals: [],
    difficulty: 'intermediario',
    content: {
      sender: 'secretaria@suaescola.edu.br',
      subject: 'Reunião de pais',
      body: 'A reunião será dia 12, às 19h. Confirme a presença com a secretaria pelo telefone da agenda.',
    },
    explanation:
      'Quem manda é a escola, não há link estranho e a confirmação é feita por um canal que a família já conhece.',
  },
  {
    kind: 'message',
    phishing: false,
    signals: [],
    difficulty: 'intermediario',
    content: {
      sender: 'Colega de turma',
      body: 'Você já terminou a missão de hoje? A minha ficou difícil, depois comparo com você!',
    },
    explanation:
      'Conversa normal entre colegas, sem pedir senha, código ou fotos.',
  },
  {
    kind: 'email',
    phishing: false,
    signals: [],
    difficulty: 'intermediario',
    content: {
      sender: 'no-reply@accounts.google.com',
      subject: 'Novo acesso à sua conta',
      body: 'Se foi você, ignore. Se não foi, peça ajuda a um adulto e troque a senha pelo site oficial.',
    },
    explanation:
      'Aviso informativo de um endereço oficial, que manda você agir pelo site oficial, e não por um link.',
  },
  {
    kind: 'site',
    phishing: false,
    signals: [],
    difficulty: 'iniciante',
    content: {
      url: 'https://www.gov.br',
      body: 'Portal do governo com informações públicas.',
    },
    explanation:
      'Endereço oficial e conteúdo informativo, sem pedir senha em troca de prêmio.',
  },
];

const ITENS: Item[] = [
  {
    label: 'O apelido do seu personagem no jogo',
    level: 'publico',
    explanation:
      'O apelido foi feito para ser visto por todos e não mostra quem você é de verdade.',
  },
  {
    label: 'O cardápio da merenda da semana',
    level: 'publico',
    explanation: 'É um aviso aberto para todas as famílias.',
  },
  {
    label: 'O horário das aulas da escola',
    level: 'publico',
    explanation: 'Informação aberta, sem risco para ninguém.',
  },
  {
    label: 'Um desenho que você fez para a escola',
    level: 'publico',
    explanation:
      'Pode ser mostrado, desde que não tenha seu nome completo nem seu endereço.',
  },
  {
    label: 'A lista de quem é da sua turma',
    level: 'interno',
    explanation: 'Fica entre a turma e a escola; não vai para desconhecidos.',
  },
  {
    label: 'O calendário de provas da turma',
    level: 'interno',
    explanation: 'É um aviso do grupo, não precisa circular fora dele.',
  },
  {
    label: 'As regras combinadas da sala de aula',
    level: 'interno',
    explanation: 'Valem para o grupo, e quem é de fora não precisa saber.',
  },
  {
    label: 'As notas de uma prova da turma',
    level: 'interno',
    explanation: 'Só quem faz parte da turma e a escola devem ver.',
  },
  {
    label: 'Seu nome completo e sua data de nascimento',
    level: 'confidencial',
    explanation:
      'São dados pessoais: só poucas pessoas de confiança precisam saber.',
  },
  {
    label: 'O endereço da sua casa',
    level: 'confidencial',
    explanation:
      'Mostra onde você mora; compartilhe só com quem a sua família confia.',
  },
  {
    label: 'O número do telefone do responsável',
    level: 'confidencial',
    explanation: 'Contato da família: só para quem precisa falar com ela.',
  },
  {
    label: 'Uma foto da sua rotina com o uniforme da escola',
    level: 'confidencial',
    explanation:
      'Mostra onde você estuda e a sua rotina: não vai para desconhecidos.',
  },
  {
    label: 'A senha do Wi-Fi da sua casa',
    level: 'confidencial',
    explanation:
      'Quem tem a senha entra na rede da família; fica entre os moradores.',
  },
  {
    label: 'A senha da sua conta nos jogos',
    level: 'secreto',
    explanation:
      'É só sua (e de um adulto de confiança): quem tem a senha vira você.',
  },
  {
    label: 'O código que chega no celular para confirmar a conta',
    level: 'secreto',
    explanation:
      'Esse código abre a conta; nunca conte a ninguém, nem a amigos.',
  },
  {
    label: 'O código de recuperação da sua conta',
    level: 'secreto',
    explanation:
      'Serve para entrar quando a senha se perde, então ninguém mais pode ter.',
  },
  {
    label: 'A senha do e-mail da família',
    level: 'secreto',
    explanation: 'Quem entra no e-mail pode trocar senhas de várias contas.',
  },
  {
    label: 'O número do cartão de crédito de um adulto',
    level: 'secreto',
    explanation:
      'Permite gastar dinheiro: só o dono usa, e criança nunca digita.',
  },
];

const PERGUNTAS: Pergunta[] = [
  {
    challenge: 4,
    order: 4,
    text: 'Chegou um link dizendo "clique ou perca seu jogo". O que você faz?',
    options: [
      'Clica rápido',
      'Não clica e mostra a um adulto',
      'Manda para os amigos',
    ],
    correct: 1,
    explanation:
      'Pressa é truque de golpista. Parar e pedir ajuda protege você.',
  },
  {
    challenge: 4,
    order: 5,
    text: 'Um site pede sua senha para entregar um prêmio. Isso é...',
    options: ['Normal', 'Um sinal de golpe', 'Obrigatório'],
    correct: 1,
    explanation: 'Prêmio de verdade nunca precisa da sua senha.',
  },
  {
    challenge: 5,
    order: 4,
    text: 'Qual é uma boa forma de criar uma senha?',
    options: [
      'Usar o seu nome',
      'Juntar palavras diferentes e números',
      'Usar 1234',
    ],
    correct: 1,
    explanation:
      'Frases com palavras e números sem relação com você são mais difíceis de adivinhar.',
  },
  {
    challenge: 5,
    order: 5,
    text: 'Um amigo pede sua senha "só para ver". Você...',
    options: [
      'Conta, ele é amigo',
      'Não conta para ninguém além de um adulto de confiança',
      'Escreve no papel e dá a ele',
    ],
    correct: 1,
    explanation:
      'Amigos mudam, e a senha precisa ficar só com você e um adulto de confiança.',
  },
  {
    challenge: 6,
    order: 4,
    text: 'Qual dessas informações você NÃO deve postar?',
    options: [
      'Seu desenho favorito',
      'O nome da sua rua e o número da casa',
      'O seu animal preferido',
    ],
    correct: 1,
    explanation: 'O endereço mostra onde você mora.',
  },
  {
    challenge: 6,
    order: 5,
    text: 'Uma foto sua com o uniforme da escola pode mostrar...',
    options: [
      'Nada de importante',
      'Em qual escola você estuda',
      'Só a cor da roupa',
    ],
    correct: 1,
    explanation: 'O uniforme e o fundo da foto podem revelar onde você está.',
  },
  {
    challenge: 7,
    order: 4,
    text: 'Uma pessoa que você não conhece pede para falar em segredo. O que fazer?',
    options: [
      'Aceitar o segredo',
      'Contar a um adulto de confiança',
      'Dar o seu endereço',
    ],
    correct: 1,
    explanation:
      'Segredo com desconhecido é sinal de perigo, e um adulto de confiança pode ajudar.',
  },
  {
    challenge: 7,
    order: 5,
    text: 'Alguém que só conhece da internet quer te encontrar. Você...',
    options: [
      'Vai sozinho',
      'Diz que não e avisa um adulto',
      'Combina e não conta a ninguém',
    ],
    correct: 1,
    explanation:
      'Nunca encontre pessoas da internet sem um adulto da família saber.',
  },
  {
    challenge: 8,
    order: 4,
    text: 'Um anúncio diz "baixe agora, é grátis!". Antes de baixar, você...',
    options: [
      'Baixa na hora',
      'Pergunta a um adulto',
      'Instala em todos os aparelhos',
    ],
    correct: 1,
    explanation:
      'Programas desconhecidos podem esconder vírus. Um adulto ajuda a conferir.',
  },
  {
    challenge: 8,
    order: 5,
    text: 'Onde é seguro comprar itens de jogo?',
    options: [
      'Em links de mensagens',
      'Na loja oficial, com um adulto',
      'Com um colega que vende',
    ],
    correct: 1,
    explanation:
      'Lojas oficiais e a presença de um adulto evitam golpes e compras por engano.',
  },
  {
    challenge: 9,
    order: 4,
    text: 'Alguém escreveu algo que te deixou triste na internet. O que ajuda?',
    options: [
      'Guardar para si',
      'Contar a um adulto e bloquear',
      'Responder com uma ofensa',
    ],
    correct: 1,
    explanation: 'Contar a um adulto e bloquear interrompe a agressão.',
  },
  {
    challenge: 9,
    order: 5,
    text: 'Você viu um colega ser xingado em um grupo. O que fazer?',
    options: [
      'Rir junto',
      'Não participar e avisar um adulto',
      'Compartilhar a mensagem',
    ],
    correct: 1,
    explanation:
      'Apoiar o colega e avisar um adulto ajuda mais do que ficar quieto.',
  },
];

/**
 * Mais conteúdo, em linguagem para crianças, para os jogos. Só insere o que ainda não existe
 * (mesmo texto) e só liga perguntas a desafios que existem; não altera nem apaga nada.
 */
export class ConteudoJogosInfantil1794873600000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    for (const a of AMOSTRAS) {
      const [existe] = (await queryRunner.query(
        'SELECT id FROM phishing_sample WHERE explanation = ? LIMIT 1',
        [a.explanation],
      )) as unknown[];
      if (existe) continue;
      await queryRunner.query(
        'INSERT INTO phishing_sample (kind, content, is_phishing, signals, explanation, difficulty, active) VALUES (?, ?, ?, ?, ?, ?, 1)',
        [
          a.kind,
          JSON.stringify(a.content),
          a.phishing ? 1 : 0,
          JSON.stringify(a.signals),
          a.explanation,
          a.difficulty,
        ],
      );
    }
    for (const i of ITENS) {
      const [existe] = (await queryRunner.query(
        'SELECT id FROM data_item WHERE label = ? LIMIT 1',
        [i.label],
      )) as unknown[];
      if (existe) continue;
      await queryRunner.query(
        'INSERT INTO data_item (label, correct_level, explanation, active) VALUES (?, ?, ?, 1)',
        [i.label, i.level, i.explanation],
      );
    }
    for (const p of PERGUNTAS) {
      const [desafio] = (await queryRunner.query(
        'SELECT id FROM challenge WHERE id = ?',
        [p.challenge],
      )) as unknown[];
      if (!desafio) continue;
      const [existe] = (await queryRunner.query(
        'SELECT id FROM question WHERE challenge_id = ? AND text = ? LIMIT 1',
        [p.challenge, p.text],
      )) as unknown[];
      if (existe) continue;
      await queryRunner.query(
        'INSERT INTO question (challenge_id, text, options, correct_index, explanation, `order`) VALUES (?, ?, ?, ?, ?, ?)',
        [
          p.challenge,
          p.text,
          JSON.stringify(p.options),
          p.correct,
          p.explanation,
          p.order,
        ],
      );
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const a of AMOSTRAS)
      await queryRunner.query(
        'DELETE FROM phishing_sample WHERE explanation = ?',
        [a.explanation],
      );
    for (const i of ITENS)
      await queryRunner.query('DELETE FROM data_item WHERE label = ?', [
        i.label,
      ]);
    for (const p of PERGUNTAS)
      await queryRunner.query(
        'DELETE FROM question WHERE challenge_id = ? AND text = ?',
        [p.challenge, p.text],
      );
  }
}
