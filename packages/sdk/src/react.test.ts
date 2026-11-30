import { route, zId } from '@buffcore/contracts';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createClient, uuidv7 } from './client.ts';
import { useRoute } from './react.ts';

// No React renderer here: `useRoute` hands back the options it gives TanStack Query.
vi.mock('@tanstack/react-query', async (load) => ({
  ...((await load()) as object),
  useQuery: (options: unknown) => options,
}));

const getThing = route({
  method: 'GET',
  path: '/v1/things/:thingId',
  params: z.object({ thingId: zId }),
  response: z.object({ id: zId }),
  name: 'get_thing',
});

describe('useRoute', () => {
  it('keys a read by the acting account', () => {
    const input = { params: { thingId: uuidv7() } };
    const key = (accountId: string) => {
      const api = createClient({ baseUrl: 'http://api', accountId });
      return (useRoute(api, getThing, input) as unknown as { queryKey: readonly unknown[] })
        .queryKey;
    };
    expect(key(uuidv7())).not.toEqual(key(uuidv7()));
  });

  it("keys a read by the client's language; useAction's paths still refresh every language", async () => {
    let language = 'en';
    const api = createClient({ baseUrl: 'http://api', getLocale: () => language });
    expect(api.locale()).toBe('en');
    const input = { params: { thingId: uuidv7() } };
    const key = () =>
      (useRoute(api, getThing, input) as unknown as { queryKey: readonly unknown[] }).queryKey;

    const en = key();
    language = 'es';
    const es = key();
    expect(en).toEqual(['GET', getThing.path, input, 'en']);
    expect(es).toEqual(['GET', getThing.path, input, 'es']);

    // `useAction(…, [path])` invalidates by the `['GET', path]` prefix.
    const queries = new QueryClient();
    queries.setQueryData(en, { id: 'x' });
    queries.setQueryData(es, { id: 'x' });
    await queries.invalidateQueries({ queryKey: ['GET', getThing.path] });
    expect(queries.getQueryState(en)?.isInvalidated).toBe(true);
    expect(queries.getQueryState(es)?.isInvalidated).toBe(true);
    queries.clear();
  });
});
