import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Devolve os acentos às perguntas do Quiz Relâmpago.
 *
 * Alguns bancos guardam as perguntas infantis sem acento ("Endereco de casa", "Voce pode usar...").
 * Para cada pergunta, procura a versão sem acento (texto e opções idênticos) e grava a versão correta.
 * Só toca em linhas que ainda estão sem acento: pergunta já correta ou editada no console não muda,
 * e rodar de novo não faz nada.
 */
const QUESTIONS: Array<{
  text: string;
  options: string[];
  explanation: string;
}> = [
  {
    text: "A mensagem diz: 'Clique agora ou perderá sua conta!'. Qual pista aparece?",
    options: [
      'Urgência exagerada',
      'Ajuda da escola',
      'Confirmação de um adulto',
    ],
    explanation:
      'Golpistas usam pressa para impedir que você pense e peça ajuda.',
  },
  {
    text: 'O endereço é seguranca-j0go.example. O que chama atenção?',
    options: [
      'A letra trocada por zero',
      'O endereço ser curto',
      'A palavra jogo',
    ],
    explanation: 'Letras trocadas podem imitar o nome de um site verdadeiro.',
  },
  {
    text: 'Qual é a atitude mais segura?',
    options: [
      'Abrir em segredo',
      'Pedir ajuda antes de clicar',
      'Responder com sua senha',
    ],
    explanation:
      'Quando houver dúvida, pare e converse com um adulto responsável.',
  },
  {
    text: 'Qual senha é a mais forte?',
    options: ['12345678', 'Escola2026', 'Baleia!Danca8Lua'],
    explanation: 'Frases longas e inesperadas são mais difíceis de adivinhar.',
  },
  {
    text: 'Sua senha vazou. O que fazer primeiro?',
    options: [
      'Trocar a senha e avisar um adulto',
      'Esperar uma semana',
      'Publicar um aviso com a senha',
    ],
    explanation: 'Trocar rapidamente reduz o risco de alguém entrar na conta.',
  },
  {
    text: 'Você pode usar a mesma senha em todos os jogos?',
    options: [
      'É melhor usar senhas diferentes',
      'Sim, sempre',
      'Só em jogos famosos',
    ],
    explanation:
      'Senhas diferentes impedem que um único vazamento abra todas as contas.',
  },
  {
    text: 'Qual item deve ficar escondido de desconhecidos?',
    options: ['Endereço de casa', 'Animal favorito', 'Cor favorita'],
    explanation:
      'O endereço mostra onde você pode ser encontrado e deve ser protegido.',
  },
  {
    text: 'Quem deve ver suas publicações?',
    options: [
      'Pessoas conhecidas e autorizadas',
      'Toda a internet',
      'Qualquer perfil novo',
    ],
    explanation: 'Contas privadas ajudam a controlar quem vê o conteúdo.',
  },
  {
    text: 'Antes de mudar a privacidade, você pode pedir ajuda a...',
    options: ['Um adulto responsável', 'Um desconhecido', 'Um anúncio'],
    explanation: 'Um adulto responsável pode revisar as opções com você.',
  },
  {
    text: 'Um desconhecido diz que estuda com você. O que fazer?',
    options: [
      'Confirmar com alguém conhecido antes de aceitar',
      'Aceitar imediatamente',
      'Enviar uma foto da escola',
    ],
    explanation:
      'Perfis podem fingir ser outra pessoa; confirme por um meio seguro.',
  },
  {
    text: 'O perfil pede uma foto particular. Qual resposta é segura?',
    options: [
      'Não enviar e contar a um adulto',
      'Enviar para provar amizade',
      'Pedir outra foto em troca',
    ],
    explanation: 'Nunca envie conteúdo particular a desconhecidos.',
  },
  {
    text: 'Se a pessoa continuar insistindo, você deve...',
    options: [
      'Bloquear e denunciar',
      'Continuar conversando',
      'Informar sua localização',
    ],
    explanation:
      'Bloquear, denunciar e pedir ajuda interrompe o contato inseguro.',
  },
  {
    text: 'Um site oferece moedas grátis em troca da senha. Isso é...',
    options: [
      'Uma armadilha',
      'Um presente garantido',
      'Uma atualização do jogo',
    ],
    explanation:
      'Serviços legítimos não pedem sua senha para entregar prêmios.',
  },
  {
    text: 'Onde compras de jogo devem ser feitas?',
    options: [
      'Nos canais oficiais e com autorização de um adulto',
      'Em links de comentários',
      'Por mensagem privada',
    ],
    explanation: 'Canais oficiais reduzem golpes e compras não autorizadas.',
  },
  {
    text: 'A oferta parece boa demais para ser verdade. O melhor é...',
    options: [
      'Parar e verificar',
      'Correr para aproveitar',
      'Compartilhar a senha',
    ],
    explanation: 'Ofertas incríveis e urgentes são uma pista comum de golpe.',
  },
  {
    text: 'Você recebeu uma mensagem ofensiva. O que fazer?',
    options: [
      'Guardar a prova e pedir ajuda',
      'Responder com outra ofensa',
      'Apagar sem contar a ninguém',
    ],
    explanation:
      'Guardar evidências e conversar com um adulto ajuda a resolver a situação.',
  },
  {
    text: 'Um grupo está rindo de um colega. Qual atitude ajuda?',
    options: [
      'Não participar e apoiar o colega',
      'Compartilhar a mensagem',
      'Criar outra piada',
    ],
    explanation: 'Não amplificar a agressão e oferecer apoio faz diferença.',
  },
  {
    text: 'Ferramentas úteis contra agressões online incluem...',
    options: [
      'Bloquear e denunciar',
      'Repassar e comentar',
      'Informar sua senha',
    ],
    explanation:
      'As plataformas oferecem bloqueio e denúncia para proteger usuários.',
  },
];

const stripAccents = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '');

export class QuestionRestoreAccents1794614400000 implements MigrationInterface {
  name = 'QuestionRestoreAccents1794614400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const question of QUESTIONS) {
      await queryRunner.query(
        'UPDATE `question` SET `text` = ?, `options` = CAST(? AS JSON), `explanation` = ? WHERE `text` = ? AND `options` = CAST(? AS JSON)',
        [
          question.text,
          JSON.stringify(question.options),
          question.explanation,
          stripAccents(question.text),
          JSON.stringify(question.options.map(stripAccents)),
        ],
      );
    }
  }

  async down(): Promise<void> {
    // Sem volta: o texto sem acento era só um defeito de cadastro.
  }
}
