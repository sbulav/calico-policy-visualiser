import { describe, expect, it } from 'vitest';

import { parsePolicyFetchUrl, PolicyTooLargeError, readTextWithLimit } from './urlPolicy';

const BASE = 'https://viz.example.com/app/';

describe('parsePolicyFetchUrl', () => {
  it('accepts absolute http and https URLs', () => {
    expect(parsePolicyFetchUrl('https://example.com/p.yaml', BASE).url?.href).toBe('https://example.com/p.yaml');
    expect(parsePolicyFetchUrl(' http://example.com/p.yaml ', BASE).url?.href).toBe('http://example.com/p.yaml');
  });

  it('resolves relative URLs against the base', () => {
    expect(parsePolicyFetchUrl('policies/p.yaml', BASE).url?.href).toBe('https://viz.example.com/app/policies/p.yaml');
  });

  it('rejects other schemes', () => {
    for (const raw of ['data:text/plain,a', 'blob:https://x/1', 'javascript:alert(1)', 'file:///etc/passwd']) {
      const result = parsePolicyFetchUrl(raw, BASE);
      expect(result.url).toBeNull();
      expect(result.error).toMatch(/http or https/);
    }
  });

  it('rejects empty and malformed input', () => {
    expect(parsePolicyFetchUrl('   ', BASE).error).toMatch(/empty/);
    expect(parsePolicyFetchUrl('http://[bad', BASE).error).toMatch(/not a valid URL/);
  });
});

function streamResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  let i = 0;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < chunks.length) {
        controller.enqueue(encoder.encode(chunks[i++]));
      } else {
        controller.close();
      }
    },
    cancel() {
      cancelled = true;
    },
  });
  const response = new Response(stream);
  Object.defineProperty(response, 'wasCancelled', { get: () => cancelled });
  return response;
}

describe('readTextWithLimit', () => {
  it('returns the full body when within the limit', async () => {
    await expect(readTextWithLimit(streamResponse(['abc', 'def']), 6)).resolves.toBe('abcdef');
  });

  it('decodes multi-byte characters split across chunks', async () => {
    const bytes = new TextEncoder().encode('é');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 1));
        controller.enqueue(bytes.slice(1));
        controller.close();
      },
    });
    await expect(readTextWithLimit(new Response(stream), 10)).resolves.toBe('é');
  });

  it('stops reading and cancels the stream once the limit is exceeded', async () => {
    const response = streamResponse(['aaaa', 'bbbb', 'cccc']);
    await expect(readTextWithLimit(response, 6)).rejects.toBeInstanceOf(PolicyTooLargeError);
    expect((response as Response & { wasCancelled: boolean }).wasCancelled).toBe(true);
  });

  it('handles a response without a body', async () => {
    await expect(readTextWithLimit(new Response(null), 10)).resolves.toBe('');
  });
});
