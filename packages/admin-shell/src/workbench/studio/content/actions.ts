// The Content place's calls to the studio's server, with the studio's own headers. An answer the
// server refused comes back as its `error` (and `message`), never thrown, so the page can say it.
import type { ContentActions } from './types.ts';

type Fetch = typeof globalThis.fetch;

async function answer<T>(res: Promise<Response>): Promise<T | { error: string; message?: string }> {
  try {
    const reply = await res;
    const body = (await reply.json().catch(() => ({}))) as T & { error?: string };
    return reply.ok ? body : { error: 'failed', ...body };
  } catch {
    return { error: 'offline' };
  }
}

export function contentActions(fetch: Fetch, headers: Record<string, string>): ContentActions {
  const post = <T>(path: string, body: unknown) =>
    answer<T>(
      fetch(path, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
  return {
    read: (signal) => answer(fetch('/api/content', { headers, signal })),
    draft: (template) => post('/api/content/draft', { template }),
  };
}
