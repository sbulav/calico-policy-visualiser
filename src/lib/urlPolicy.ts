import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';

type DecodePolicyResult = {
  yaml: string | null;
  error: string | null;
};

// Upper bound for YAML loaded from deep links or remote URLs.
// Real policies are a few KB; this guards against DoS via huge
// (or decompression-amplified) payloads parsed on the main thread.
export const MAX_POLICY_YAML_CHARS = 1_000_000;

export function decodePolicyParam(value: string): DecodePolicyResult {
  if (!value) {
    return { yaml: null, error: 'Policy parameter is empty.' };
  }

  if (value.length > MAX_POLICY_YAML_CHARS) {
    return { yaml: null, error: 'Deep link policy payload is too large.' };
  }

  if (value.startsWith('lz:')) {
    const encoded = value.slice(3);
    if (!encoded) {
      return { yaml: null, error: 'Deep link policy payload is empty.' };
    }

    const decompressed = decompressFromEncodedURIComponent(encoded);
    if (!decompressed) {
      return { yaml: null, error: 'Failed to decompress deep link policy payload.' };
    }

    if (decompressed.length > MAX_POLICY_YAML_CHARS) {
      return { yaml: null, error: 'Deep link policy payload is too large.' };
    }

    return { yaml: decompressed, error: null };
  }

  return { yaml: value, error: null };
}

export function encodePolicyParam(yaml: string, compress: boolean): string {
  if (compress) {
    return `lz:${compressToEncodedURIComponent(yaml)}`;
  }

  return encodeURIComponent(yaml);
}

type ParseFetchUrlResult = {
  url: URL | null;
  error: string | null;
};

/**
 * Resolve a user- or link-supplied policy URL against `base` and accept only
 * http(s), so a deep link cannot point the fetch at `data:`, `blob:` or
 * other schemes.
 */
export function parsePolicyFetchUrl(raw: string, base: string): ParseFetchUrlResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { url: null, error: 'Policy URL is empty.' };
  }

  let url: URL;
  try {
    url = new URL(trimmed, base);
  } catch {
    return { url: null, error: 'Policy URL is not a valid URL.' };
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { url: null, error: 'Policy URL must use http or https.' };
  }

  return { url, error: null };
}

export class PolicyTooLargeError extends Error {
  constructor() {
    super('Fetched policy is too large.');
    this.name = 'PolicyTooLargeError';
  }
}

/**
 * Read a response body as text, stopping as soon as it exceeds `maxChars`.
 * Unlike `response.text()`, a huge or endless body without a truthful
 * Content-Length is never fully buffered.
 */
export async function readTextWithLimit(response: Response, maxChars: number): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    if (text.length > maxChars) throw new PolicyTooLargeError();
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    if (text.length > maxChars) {
      await reader.cancel();
      throw new PolicyTooLargeError();
    }
  }

  text += decoder.decode();
  if (text.length > maxChars) throw new PolicyTooLargeError();
  return text;
}
