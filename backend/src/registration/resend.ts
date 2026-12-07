/** Chamada HTTP ao Resend; erro com motivo sanitizado (sem chave, link ou e-mail). */
export async function postarNoResend({
  apiKey,
  from,
  to,
  subject,
  html,
  text,
  headers,
  idempotencyKey,
}: {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
  idempotencyKey: string;
}): Promise<void> {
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
  if (!response.ok) throw await erroDaResposta(response);
}

async function erroDaResposta(response: Response): Promise<Error> {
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
