import {
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { RedisService } from '../redis/redis.service';
import { EmailContent, renderEmailHtml } from './email-layout';
import { currentPublicEmailGate } from './public-email-budget';
import {
  CategoriaEmail,
  OrcamentoEmailEsgotado,
  OrcamentoEmailGlobal,
} from './email-orcamento';

const EMAIL_ASSETS_VERSION = '2';

type LinkEmailContent = Omit<
  EmailContent,
  'action' | 'note' | 'showFallbackLink'
> & {
  subject: string;
  introduction: string;
  actionLabel: string;
  path?: string;
  expiry?: string;
};

interface EmailMessage {
  subject: string;
  text: string;
  html: string;
}

/** E-mail montado por outro módulo sobre o mesmo layout (ex.: responsáveis). */
export interface ComposedEmail {
  subject: string;
  text: string;
  content: EmailContent;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  private readonly orcamento: OrcamentoEmailGlobal;

  constructor(@Optional() redis?: RedisService) {
    this.orcamento = new OrcamentoEmailGlobal(redis, this.logger);
  }

  async sendVerification(to: string, token: string): Promise<void> {
    return this.sendLink(to, token, {
      subject: 'Confirme seu e-mail na SecurePlay',
      introduction: 'Confirme seu e-mail para ativar seu acesso: ',
      preheader: 'Falta só um clique para ativar seu acesso à SecurePlay.',
      eyebrow: 'Confirmação de e-mail',
      title: 'Falta só um clique para começar a',
      highlight: 'aventura.',
      paragraphs: [
        'Recebemos seu cadastro na SecurePlay. Confirme que este endereço é seu para ativar seu acesso.',
      ],
      actionLabel: 'Confirmar meu e-mail',
      safety:
        'Não fez este cadastro? Ignore este e-mail: sem a confirmação, nenhum acesso é ativado.',
    });
  }

  async sendPasswordSetup(to: string, token: string): Promise<void> {
    return this.sendLink(to, token, {
      subject: 'Defina sua senha na SecurePlay',
      introduction: 'Abra o link para definir sua senha e ativar seu acesso: ',
      preheader: 'Crie sua senha para entrar na SecurePlay.',
      eyebrow: 'Ativação de acesso',
      title: 'Escolha sua senha e',
      highlight: 'dê o play.',
      paragraphs: [
        'Seu acesso à SecurePlay está quase pronto. Abra o link para definir sua senha e ativar sua conta.',
      ],
      actionLabel: 'Definir minha senha',
      safety:
        'Não esperava este e-mail? Ignore esta mensagem: sem definir a senha, nenhum acesso é ativado.',
    });
  }

  async sendPasswordReset(
    to: string,
    token: string,
    minutes: number,
  ): Promise<void> {
    return this.sendLink(to, token, {
      subject: 'Recupere sua senha na SecurePlay',
      introduction:
        'Recebemos um pedido para redefinir sua senha. Abra o link para criar uma nova: ',
      path: '/recuperar-acesso',
      expiry: `O link expira em ${minutes} minutos e só pode ser usado uma vez.`,
      preheader: `Use o link para criar uma nova senha. Ele vale por ${minutes} minutos.`,
      eyebrow: 'Recuperação de senha',
      title: 'Vamos criar uma nova senha e voltar ao',
      highlight: 'jogo.',
      paragraphs: [
        'Recebemos um pedido para redefinir a senha da sua conta na SecurePlay. Use o botão abaixo para criar uma nova.',
      ],
      actionLabel: 'Criar nova senha',
      safety:
        'Não pediu para trocar a senha? Ignore este e-mail: sua senha atual continua valendo.',
    });
  }

  async sendMfaRecovery(
    to: string,
    token: string,
    minutes: number,
  ): Promise<void> {
    return this.sendLink(to, token, {
      subject: 'Cadastre de novo a verificação em duas etapas na SecurePlay',
      introduction:
        'A gestão da plataforma redefiniu a verificação em duas etapas da sua conta. Abra o link para cadastrar o app autenticador de novo: ',
      path: '/recuperar-mfa',
      expiry: `O link expira em ${minutes} minutos e só pode ser usado para um cadastro.`,
      preheader: `Cadastre o app autenticador de novo. O link vale por ${minutes} minutos.`,
      eyebrow: 'Recuperação da verificação em duas etapas',
      title: 'Vamos proteger sua conta de novo e voltar ao',
      highlight: 'jogo.',
      paragraphs: [
        'A gestão da plataforma redefiniu a verificação em duas etapas da sua conta. O app autenticador e os códigos de recuperação antigos não valem mais, e as sessões abertas foram encerradas.',
        'Abra o link, entre com seu e-mail e sua senha e cadastre o app autenticador de novo. Até lá, não é possível entrar só com a senha.',
      ],
      actionLabel: 'Cadastrar o app autenticador',
      safety:
        'Não pediu esta recuperação? Não abra o link e avise a gestão da plataforma imediatamente.',
    });
  }

  async sendAccessGuidance(to: string, requestId: string): Promise<void> {
    const login = this.siteLink('/login').toString();
    const setup = this.siteLink('/verifique-email?mode=password').toString();
    const subject = 'Orientações de acesso à SecurePlay';
    return this.sendMessage(
      to,
      {
        subject,
        text:
          'Recebemos uma solicitação de cadastro para este endereço. Se você já possui acesso, entre em ' +
          login +
          '\nSe ainda precisa confirmar seu endereço ou definir a senha inicial, peça instruções em ' +
          setup +
          '\nPara recuperar uma senha já definida, use "Esqueci minha senha" na tela de entrada. Se não fez esta solicitação, ignore esta mensagem. Sua conta não foi alterada.',
        html: renderEmailHtml(
          subject,
          {
            preheader:
              'Recebemos uma solicitação de cadastro para este endereço.',
            eyebrow: 'Orientações de acesso',
            title: 'Recebemos um pedido de cadastro para',
            highlight: 'este e-mail.',
            paragraphs: [
              'Se você já possui acesso, é só entrar com seu e-mail e senha.',
              'Se ainda precisa confirmar seu endereço ou definir a senha inicial, peça novas instruções. Para recuperar uma senha já definida, use "Esqueci minha senha" na tela de entrada.',
            ],
            action: { label: 'Entrar na SecurePlay', url: login },
            secondary: { label: 'Pedir novas instruções', url: setup },
            safety:
              'Não fez esta solicitação? Ignore esta mensagem. Sua conta não foi alterada.',
          },
          this.brand(),
        ),
      },
      'access-guidance-' + requestId,
    );
  }

  /**
   * Envia um e-mail montado por outro módulo no layout padrão. Todo texto dinâmico
   * passa pelo escape do layout; `headers` aceita só cabeçalhos List-* de descadastro.
   * `categoria` decide a prioridade no orçamento diário global (resumos ficam
   * fora da reserva dos transacionais).
   */
  async sendComposed(
    to: string,
    { subject, text, content }: ComposedEmail,
    idempotencyKey: string,
    headers: Record<string, string> = {},
    categoria: CategoriaEmail = 'transacional',
  ): Promise<void> {
    // Nomes de turma e escola entram no assunto: quebra de linha ou caractere de
    // controle vira espaço, e cabeçalho com CR/LF é descartado (sem injeção).
    const assunto = subject
      .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return this.sendMessage(
      to,
      {
        subject: assunto,
        text,
        html: renderEmailHtml(assunto, content, this.brand()),
      },
      idempotencyKey,
      Object.fromEntries(
        Object.entries(headers).filter(
          ([name, valor]) =>
            /^List-[A-Za-z-]+$/.test(name) && !/[\r\n]/.test(valor),
        ),
      ),
      categoria,
    );
  }

  /**
   * Leitura sem consumo: o orçamento global do dia ainda tem espaço para a
   * categoria? Os jobs de resumo perguntam antes de marcar um destinatário.
   */
  orcamentoDisponivel(
    categoria: CategoriaEmail,
    agora: Date = new Date(),
  ): Promise<boolean> {
    return this.orcamento.disponivel(categoria, agora);
  }

  /** Endereço absoluto do site (PUBLIC_SITE_URL); o token vai no fragmento, fora dos logs. */
  siteUrl(path: string, fragment?: string): string {
    const url = this.siteLink(path);
    if (fragment) url.hash = fragment;
    return url.toString();
  }

  private async sendLink(
    to: string,
    token: string,
    {
      subject,
      introduction,
      actionLabel,
      path = '/confirmar-email',
      expiry = 'O link expira em até 24 horas.',
      ...content
    }: LinkEmailContent,
  ): Promise<void> {
    const url = this.siteLink(path);
    url.hash = token;
    const link = url.toString();
    return this.sendMessage(
      to,
      {
        subject,
        text: introduction + link + '\n' + expiry,
        html: renderEmailHtml(
          subject,
          {
            ...content,
            action: { label: actionLabel, url: link },
            note: expiry,
            showFallbackLink: true,
          },
          this.brand(),
        ),
      },
      'verify-' + createHash('sha256').update(token).digest('hex'),
    );
  }

  private brand() {
    const asset = (file: string) => {
      const url = this.siteLink('/email/' + file);
      // O proxy de imagens do Gmail guarda o resultado por endereço, inclusive falhas;
      // trocar a versão força uma nova busca quando as imagens mudam.
      url.searchParams.set('v', EMAIL_ASSETS_VERSION);
      return url.toString();
    };
    return {
      home: this.siteLink('/').toString(),
      logo: asset('secureplay-logo-blue.png'),
      logoDark: asset('secureplay-logo-cream.png'),
      symbol: asset('secureplay-symbol-cream.png'),
    };
  }

  private siteLink(path: string): URL {
    try {
      const url = new URL(path, process.env.PUBLIC_SITE_URL?.trim());
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
      return url;
    } catch {
      throw new ServiceUnavailableException('Envio de e-mail indisponível');
    }
  }

  private async sendMessage(
    to: string,
    { subject, text, html }: EmailMessage,
    idempotencyKey: string,
    headers: Record<string, string> = {},
    categoria: CategoriaEmail = 'transacional',
  ): Promise<void> {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const from = process.env.EMAIL_FROM?.trim();
    if (!apiKey || !from)
      throw new ServiceUnavailableException('Envio de e-mail indisponível');
    const publicGate = currentPublicEmailGate();
    if (publicGate && !(await publicGate())) {
      this.logger.warn(
        'Orçamento diário de e-mails públicos esgotado; envio não realizado.',
      );
      throw new ServiceUnavailableException('Envio de e-mail indisponível');
    }
    if (!(await this.orcamento.consumir(categoria))) {
      this.logger.warn(
        `Orçamento diário global de e-mails esgotado para ${categoria}; envio não realizado.`,
      );
      throw new OrcamentoEmailEsgotado(categoria);
    }
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + apiKey,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          from,
          to: [to],
          subject,
          html,
          text,
          ...(Object.keys(headers).length ? { headers } : {}),
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw await this.responseError(response);
    } catch (error) {
      this.logger.warn(
        error instanceof Error ? error.message : 'Falha no envio de e-mail',
      );
      throw new ServiceUnavailableException('Não foi possível enviar o e-mail');
    }
  }

  private async responseError(response: Response): Promise<Error> {
    const body = (await response.json().catch(() => null)) as {
      message?: unknown;
      error?: unknown;
    } | null;
    const reason =
      typeof body?.message === 'string'
        ? body.message
        : typeof body?.error === 'string'
          ? body.error
          : 'motivo não informado';
    const safeReason = reason
      .replace(/\bre_[A-Za-z0-9_-]+\b/g, '[chave ocultada]')
      .replace(/https?:\/\/\S+/g, '[link ocultado]')
      .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[e-mail ocultado]')
      .slice(0, 400);
    return new Error(`Resend ${response.status}: ${safeReason}`);
  }
}
