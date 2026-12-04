import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Devolve os acentos aos exemplos de mensagens do jogo Detetives de Mensagens.
 *
 * Troca cada trecho sem acento pela versão correta no texto da mensagem (JSON) e na explicação.
 * Só mexe em trechos idênticos aos do cadastro original; rodar de novo não altera nada.
 */
const TEXTS: Array<[string, string]> = [
  [
    'ACAO URGENTE: sua conta sera bloqueada',
    'AÇÃO URGENTE: sua conta será bloqueada',
  ],
  [
    'Dominio do remetente e da URL nao sao oficiais, e a mensagem usa urgencia para pressionar. Bancos nao pedem confirmacao de dados por link.',
    'Domínio do remetente e da URL não são oficiais, e a mensagem usa urgência para pressionar. Bancos não pedem confirmação de dados por link.',
  ],
  [
    'Ola, seu holerite deste mes ja esta disponivel no portal interno. Acesse pelo sistema habitual.',
    'Olá, seu holerite deste mês já está disponível no portal interno. Acesse pelo sistema habitual.',
  ],
  ['Holerite de referencia disponivel', 'Holerite de referência disponível'],
  [
    'Remetente do dominio corporativo, sem link suspeito e sem pressao. Comunicacao interna legitima.',
    'Remetente do domínio corporativo, sem link suspeito e sem pressão. Comunicação interna legítima.',
  ],
  [
    'Voce ganhou um premio! Clique para resgatar agora: bit.ly/premio-vc',
    'Você ganhou um prêmio! Clique para resgatar agora: bit.ly/premio-vc',
  ],
  [
    'Premio inesperado e link encurtado escondendo o destino real sao sinais classicos de golpe.',
    'Prêmio inesperado e link encurtado escondendo o destino real são sinais clássicos de golpe.',
  ],
  [
    'Pagina de login identica a da Microsoft pedindo email e senha corporativos.',
    'Página de login idêntica à da Microsoft pedindo e-mail e senha corporativos.',
  ],
  [
    'O dominio esta escrito errado (microsft) imitando o oficial. Sempre confira o endereco antes de digitar credenciais.',
    'O domínio está escrito errado (microsft) imitando o oficial. Sempre confira o endereço antes de digitar credenciais.',
  ],
  [
    'Detectamos um login no seu dispositivo. Se foi voce, ignore este email.',
    'Detectamos um login no seu dispositivo. Se foi você, ignore este e-mail.',
  ],
  [
    'Notificacao informativa de um dominio oficial, sem pedir clique nem dados. Comportamento legitimo.',
    'Notificação informativa de um domínio oficial, sem pedir clique nem dados. Comportamento legítimo.',
  ],
];

const SAMPLE_SELECT = 'SELECT id, content, explanation FROM `phishing_sample`';

export class PhishingSampleRestoreAccents1794700800000 implements MigrationInterface {
  name = 'PhishingSampleRestoreAccents1794700800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const rows = (await queryRunner.query(SAMPLE_SELECT)) as Array<{
      id: number;
      content: unknown;
      explanation: string;
    }>;
    for (const row of rows) {
      const original =
        typeof row.content === 'string'
          ? row.content
          : JSON.stringify(row.content);
      const content = JSON.parse(original) as Record<string, unknown>;
      let changed = false;
      for (const key of Object.keys(content)) {
        const value = content[key];
        if (typeof value !== 'string') continue;
        const fixed = fix(value);
        if (fixed !== value) {
          content[key] = fixed;
          changed = true;
        }
      }
      const explanation = fix(row.explanation);
      if (!changed && explanation === row.explanation) continue;
      await queryRunner.query(
        'UPDATE `phishing_sample` SET `content` = CAST(? AS JSON), `explanation` = ? WHERE `id` = ?',
        [JSON.stringify(content), explanation, row.id],
      );
    }
  }

  async down(): Promise<void> {
    // Sem volta: o texto sem acento era só um defeito de cadastro.
  }
}

function fix(value: string): string {
  let result = value;
  for (const [from, to] of TEXTS) result = result === from ? to : result;
  return result;
}
