import { rejectDraft } from '@buffcore/contracts/automation';
import { rejectCall } from '@buffcore/contracts/rules';
import { createClient } from '@buffcore/sdk';
import { defineModule, handle } from '@buffcore/server';
import { actAs, createTestApp } from '@buffcore/server/testing';
import { expect, it } from 'vitest';

it('SDK bodyless rejects compile, send no body and default through the actual server parser', async () => {
  const received: unknown[] = [];
  const test = await createTestApp({
    modules: [
      defineModule({
        key: 'preflight',
        description: 'Exact rejection schemas through the SDK and server',
        routes: [rejectCall, rejectDraft].map((route) =>
          handle(route, async ({ body }) => {
            received.push(body);
            return { resolution: 'rejected' as const };
          }),
        ),
      }),
    ],
  });
  const api = createClient({
    baseUrl: 'https://example.test',
    fetch: async (url, init) => {
      expect(init?.body).toBeUndefined();
      expect(new Headers(init?.headers).has('content-type')).toBe(false);
      const response = await test.server.inject({
        method: 'POST',
        url: new URL(String(url)).pathname,
        headers: actAs({ kind: 'operator', id: 'owner', roles: ['owner'] }),
      });
      expect(response.statusCode).toBe(200);
      return new Response(response.body, { status: response.statusCode });
    },
  });
  try {
    const params = { itemId: '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d' };
    expect(await api.call(rejectCall, { params })).toEqual({ resolution: 'rejected' });
    expect(await api.call(rejectDraft, { params })).toEqual({ resolution: 'rejected' });
    expect(received).toEqual([{}, {}]);
  } finally {
    await test.close();
  }
});
