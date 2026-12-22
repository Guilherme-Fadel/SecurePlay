export interface EmailLink {
  label: string;
  url: string;
}

export interface EmailContent {
  preheader: string;
  /** Linha curta acima do título (ex.: "Confirmação de e-mail"). */
  eyebrow?: string;
  title: string;
  highlight: string;
  paragraphs: string[];
  action: EmailLink;
  secondary?: EmailLink;
  note?: string;
  showFallbackLink?: boolean;
  /** Bloco de números/linhas depois do destaque (ex.: resumo da semana). */
  details?: EmailDetails;
  /** Mais blocos do mesmo tipo, depois de `details` (ex.: um por turma). */
  sections?: EmailDetails[];
  safety: string;
  /** Mantido por compatibilidade; o layout simples não mostra título na dica. */
  safetyTitle?: string;
  /** Troca a frase do rodapé sobre por que o e-mail chegou. */
  footer?: string;
  /** Link de descadastro no rodapé. */
  unsubscribe?: EmailLink;
}

export interface EmailDetails {
  title: string;
  items: Array<{ label: string; value: string }>;
  note?: string;
  /** Link discreto no fim do bloco (ex.: abrir a turma no console). */
  link?: EmailLink;
}

export interface EmailBrand {
  home: string;
  logo: string;
  /** Não usados no layout simples; mantidos para quem já monta a marca. */
  logoDark?: string;
  symbol?: string;
}

const FONT = 'Arial,Helvetica,sans-serif';
const TEXT = '#1F2937';
const MUTED = '#5B6472';
const LINK = '#1D50C2';
const LINE = '#E5E7EB';

const escapeHtml = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ] as string,
  );

const paragraph = (text: string, style = ''): string =>
  `<p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:1.55;color:${TEXT};${style}">${text}</p>`;

const small = (text: string, style = ''): string =>
  `<p style="margin:0 0 12px;font-family:${FONT};font-size:14px;line-height:1.5;color:${MUTED};${style}">${text}</p>`;

const link = ({ label, url }: EmailLink): string =>
  `<a href="${escapeHtml(url)}" target="_blank" style="color:${LINK};text-decoration:underline;">${escapeHtml(label)}</a>`;

// Botão discreto, do tamanho de um link: e-mail de serviço, não peça de campanha.
const button = ({ label, url }: EmailLink): string => `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 20px;">
  <tr>
    <td bgcolor="#2662E7" style="background:#2662E7;border-radius:8px;">
      <a href="${escapeHtml(url)}" target="_blank" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:16px;font-weight:bold;line-height:1.2;color:#FFFFFF;text-decoration:none;border-radius:8px;">${escapeHtml(label)}</a>
    </td>
  </tr>
</table>`;

const detailsBlock = (details: EmailDetails): string => `
<p style="margin:8px 0 8px;font-family:${FONT};font-size:16px;font-weight:bold;line-height:1.4;color:${TEXT};">${escapeHtml(details.title)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;">
  ${details.items
    .map(
      (item) => `<tr>
    <td style="padding:6px 12px 6px 0;border-top:1px solid ${LINE};font-family:${FONT};font-size:15px;line-height:1.45;color:${TEXT};">${escapeHtml(item.label)}</td>
    <td align="right" style="padding:6px 0;border-top:1px solid ${LINE};font-family:${FONT};font-size:15px;font-weight:bold;line-height:1.45;color:${TEXT};text-align:right;">${escapeHtml(item.value)}</td>
  </tr>`,
    )
    .join('')}
</table>
${details.note ? small(escapeHtml(details.note)) : ''}
${details.link ? small(link(details.link), 'margin-bottom:20px;') : ''}`;

/**
 * Layout dos e-mails da SecurePlay. Todos são de serviço (confirmação, senha,
 * resumo pedido pela pessoa), então o visual imita uma mensagem comum: fundo
 * branco, texto corrido, um logo pequeno, um botão discreto e nada de banner,
 * slogan, fonte externa ou prévia com caracteres invisíveis. Isso pesa para o
 * Gmail classificar como Principal e não como Promoções.
 */
export function renderEmailHtml(
  subject: string,
  content: EmailContent,
  brand: EmailBrand,
): string {
  const heading = [content.title, content.highlight]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ');
  const body = content.paragraphs
    .map((text) => paragraph(escapeHtml(text)))
    .join('');
  const sections = [
    ...(content.details ? [content.details] : []),
    ...(content.sections ?? []),
  ]
    .map(detailsBlock)
    .join('');
  const fallback = content.showFallbackLink
    ? small(
        `Se o botão não abrir, copie este endereço no navegador:<br><a href="${escapeHtml(content.action.url)}" target="_blank" style="color:${LINK};text-decoration:underline;word-break:break-all;">${escapeHtml(content.action.url)}</a>`,
      )
    : '';
  const footer = escapeHtml(
    content.footer ??
      'Você recebeu este e-mail porque este endereço foi informado na SecurePlay.',
  );

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#FFFFFF;">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${escapeHtml(content.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="background:#FFFFFF;">
  <tr>
    <td align="center" style="padding:24px 16px 32px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
        <tr>
          <td align="left" style="padding:0 0 24px;">
            <a href="${escapeHtml(brand.home)}" target="_blank" style="text-decoration:none;"><img src="${escapeHtml(brand.logo)}" width="132" alt="SecurePlay" style="display:block;width:132px;height:auto;border:0;font-family:${FONT};font-size:18px;font-weight:bold;color:#2662E7;"></a>
          </td>
        </tr>
        <tr>
          <td align="left" style="text-align:left;">
            ${content.eyebrow ? small(escapeHtml(content.eyebrow), 'margin-bottom:6px;') : ''}
            <h1 style="margin:0 0 16px;font-family:${FONT};font-size:22px;font-weight:bold;line-height:1.3;color:${TEXT};">${escapeHtml(heading)}</h1>
            ${body}
            ${button(content.action)}
            ${content.secondary ? paragraph(link(content.secondary)) : ''}
            ${content.note ? small(escapeHtml(content.note)) : ''}
            ${fallback}
            ${sections}
            ${small(`${escapeHtml(content.safety)} A SecurePlay nunca pede sua senha por e-mail.`, 'margin-top:8px;')}
          </td>
        </tr>
        <tr>
          <td align="left" style="padding:20px 0 0;border-top:1px solid ${LINE};">
            <p style="margin:0;font-family:${FONT};font-size:12px;line-height:1.6;color:${MUTED};">${footer}${content.unsubscribe ? ' ' + link(content.unsubscribe) : ''}<br>SecurePlay &middot; Segurança digital para escolas.</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}
