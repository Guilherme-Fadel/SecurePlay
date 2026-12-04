/**
 * Só deixa passar URL http(s) absoluta para `src` de imagem e vídeo da aula.
 * O servidor já só devolve URLs assinadas do S3; isto é a segunda barreira
 * contra `javascript:`, `data:` e afins caso algo escape no caminho.
 */
export function urlSegura(url: string | null | undefined): string | null {
  if (typeof url !== 'string' || !url) return null;
  try {
    const parsed = new URL(url);
    const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    return parsed.protocol === 'https:' || (parsed.protocol === 'http:' && local) ? parsed.toString() : null;
  } catch {
    return null;
  }
}
