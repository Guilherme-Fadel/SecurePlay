/** Palavra da lista de respostas com as dicas possíveis. */
export interface PalavraEntry {
  word: string;
  hints: readonly string[];
}

/**
 * Palavras sorteadas pelo servidor (tema segurança digital e tecnologia, para 6 a 12
 * anos), uma por linha: `PALAVRA | dica 1 | dica 2`. A partida sorteia a palavra e uma
 * das dicas. Nunca vão para o navegador antes do fim da partida, e a dica só depois de
 * `PALAVRA_HINT_AFTER_WRONG` tentativas erradas (ver `palavra.handler.ts`). Todas estão
 * em `palavra-valid-words-5.txt` (a spec confere).
 */
const ANSWERS_TABLE = `
SENHA | Ela protege a sua conta. Não conte para ninguém. | Segredo com letras e números que só você deve saber.
VIRUS | Um programa perigoso que pode deixar o computador doente. | Pode chegar escondido em um arquivo baixado sem cuidado.
EMAIL | Uma mensagem que chega pela internet, com endereço e arroba. | Caixa de entrada, assunto e destinatário fazem parte dele.
NUVEM | Lugar na internet onde arquivos podem ficar guardados. | No céu ela tem chuva; no computador, guarda arquivos.
DADOS | Informações que devemos cuidar com atenção. | Nome, idade e endereço são exemplos deles.
REDES | Lugares da internet para conversar e compartilhar. | Também servem para pescar ou para ligar computadores.
JOGOS | Missões divertidas para aprender brincando. | Têm fases, pontos e às vezes um chefão no final.
VIDEO | Imagem que se mexe na tela. | Você pode assistir, pausar e voltar.
MOUSE | Ajudante usado para apontar e clicar no computador. | Tem nome de bicho pequeno em inglês e anda sobre a mesa.
PIXEL | Pequeno quadradinho que ajuda a formar uma imagem na tela. | Milhões deles juntos formam uma foto no celular.
BOTAO | Você aperta este item para fazer algo acontecer na tela. | Fica na camisa ou no controle do videogame.
FOTOS | Imagens de momentos que merecem cuidado ao compartilhar. | A câmera do celular serve para tirá-las.
CHAVE | Também pode ser uma forma de abrir algo protegido. | Abre a porta de casa e cabe no bolso.
SITES | Páginas que visitamos na internet. | Têm endereço que começa com www ou https.
AVISO | Um sinal importante para parar e prestar atenção. | Mensagem que alerta sobre algo antes de acontecer.
SINAL | Algo que pode mostrar se uma mensagem é segura ou estranha. | O semáforo mostra um deles em verde, amarelo ou vermelho.
AMIGO | Pessoa que respeita você e suas informações. | Alguém em quem você confia de verdade, fora da tela também.
GRUPO | Pessoas reunidas para aprender ou brincar juntas. | Na conversa do celular, reúne a turma toda.
TELAS | Elas mostram imagens, jogos e mensagens. | Celular, tablet e televisão têm uma delas.
LOGIN | Momento de entrar na sua conta com nome e senha. | Palavra em inglês para o ato de entrar em um sistema.
CONTA | Seu cadastro em um jogo ou aplicativo. | No banco ela guarda dinheiro; no jogo, seu progresso.
TECLA | Você aperta uma delas para digitar uma letra. | O teclado tem muitas, uma para cada letra.
CABOS | Fios que levam energia ou internet de um lugar a outro. | Ligam o carregador ao celular.
ROBOS | Máquinas que podem ser programadas para fazer tarefas. | Aparecem em filmes com braços de metal e luzes.
DRONE | Pequena aeronave controlada a distância. | Voa com hélices e pode tirar fotos lá do alto.
LINKS | Você clica neles para ir de uma página a outra. | Antes de clicar, confira para onde eles levam.
TEXTO | Conjunto de palavras escritas. | Uma redação ou uma mensagem escrita é um deles.
PASTA | No computador, ela guarda arquivos organizados. | Na escola, guarda folhas; na escova, limpa os dentes.
ICONE | Pequeno desenho que representa um aplicativo. | A lixeira e a lupa na tela são exemplos.
MENUS | Listas de opções em um programa ou restaurante. | Aparecem quando você toca nas três linhas do app.
ANEXO | Arquivo que vem junto com um e-mail. | Não abra este arquivo se vier de quem você não conhece.
GOLPE | Truque de quem quer enganar você na internet. | Mensagem de prêmio fácil pode ser um deles.
FALSO | O contrário de verdadeiro. | Perfil que finge ser outra pessoa é assim.
BOATO | Notícia que se espalha sem ser verdade. | Antes de repassar, confira se não é um deles.
FATOS | Coisas que aconteceram de verdade. | Uma boa notícia se baseia neles, não em fofoca.
RISCO | Chance de algo dar errado. | Clicar em link estranho é correr um deles.
TRAVA | Ela impede que alguém abra ou use algo. | O celular tem uma na tela para ninguém mexer.
COFRE | Caixa forte para guardar coisas valiosas. | Lugar seguro com segredo para abrir.
PORTA | Por ela você entra e sai de casa. | Mantê-la fechada é um jeito de se proteger.
PILHA | Pequena fonte de energia de controles e brinquedos. | Tem lado positivo e negativo.
PLACA | Peça do computador cheia de circuitos. | Também é aquela com letras e números no carro.
CARGA | O celular avisa quando ela está acabando. | Bateria em 100% está com ela completa.
FILME | História contada em imagens que se mexem. | Assistido no cinema com pipoca.
CANAL | Lugar onde alguém publica vídeos na internet. | Na TV, você troca de um para outro com o controle.
BUSCA | Ato de procurar algo na internet. | Você digita na lupa e aperta Enter para fazer uma.
LISTA | Itens escritos um embaixo do outro. | De compras, de chamada ou de tarefas.
LETRA | O alfabeto tem 26 delas. | A, B e C são exemplos.
FRASE | Conjunto de palavras com sentido completo. | Começa com letra maiúscula e termina com ponto.
PROVA | Algo que mostra que uma coisa é verdade. | Na escola, serve para mostrar o que você aprendeu.
AJUDA | Peça isso a um adulto quando algo na internet assustar você. | Socorro, apoio, uma mãozinha.
REGRA | Combinado que todos devem seguir. | Todo jogo tem as dele.
TEMPO | O relógio mostra quanto dele passou. | Na tela, é bom combinar um limite dele.
PAUSA | Parada rápida para descansar. | No jogo, você aperta o botão dela para parar um pouco.
AUDIO | Mensagem gravada com a sua voz. | Você ouve, não lê.
LOCAL | Onde você está agora. | Compartilhar isso com desconhecidos não é seguro.
PISTA | Indício que ajuda a descobrir um mistério. | Detetives seguem várias delas.
MAPAS | Desenhos que mostram ruas e caminhos. | O aplicativo de GPS mostra vários deles.
SORTE | Quem promete um prêmio por ela na internet pode estar mentindo. | Trevo de quatro folhas traz isso, dizem.
NOMES | Todo mundo tem um; na internet, cuidado ao mostrar o completo. | Na chamada da escola, a professora lê vários deles.
IDADE | Quantos anos você tem. | Alguns aplicativos pedem um mínimo dela para criar conta.
RADIO | Aparelho para ouvir música e notícias. | Tem estações AM e FM.
ONDAS | O sinal do celular viaja por elas, sem fio. | No mar, elas são boas para surfar.
PRINT | Foto da tela do celular ou do computador. | Cuidado: uma conversa pode virar um e se espalhar.
CLONE | Cópia idêntica de alguma coisa. | Golpistas fazem isso com contas de mensagens.
FONTE | De onde vem uma informação. | Também é o estilo das letras em um texto.
`;

export const PALAVRA_ANSWERS: readonly PalavraEntry[] = ANSWERS_TABLE.trim()
  .split('\n')
  .map((line) => {
    const [word, ...hints] = line.split('|').map((part) => part.trim());
    return { word, hints };
  });

/**
 * Palavras do dia a dia da criança (concretas e frequentes), usadas no nível fácil e em
 * toda a faixa de 6 a 8 anos (J8). As demais respostas ficam para o médio e o difícil.
 * Todas continuam com 5 letras: palavras mais curtas pedem dicionário e tabuleiro novos.
 */
export const PALAVRA_FACEIS: ReadonlySet<string> = new Set([
  'SENHA',
  'EMAIL',
  'JOGOS',
  'VIDEO',
  'MOUSE',
  'FOTOS',
  'CHAVE',
  'SITES',
  'BOTAO',
  'AMIGO',
  'GRUPO',
  'TELAS',
  'TECLA',
  'ROBOS',
  'TEXTO',
  'PASTA',
  'FALSO',
  'PORTA',
  'PILHA',
  'FILME',
  'LISTA',
  'LETRA',
  'AJUDA',
  'REGRA',
  'TEMPO',
  'PAUSA',
  'MAPAS',
  'NOMES',
  'IDADE',
  'COFRE',
]);
