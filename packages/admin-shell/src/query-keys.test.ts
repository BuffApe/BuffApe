import { listAudit } from '@buffcore/contracts/audit';
import { getContentVersion } from '@buffcore/contracts/content';
import { createClient } from '@buffcore/sdk';
import { describe, expect, it, vi } from 'vitest';
import { usePagedRoute } from './hooks.ts';
import { useVersionContents } from './screens/inbox/useVersionContents.tsx';
import { drafting } from './test/content.tsx';

// No React renderer here: the hooks hand their query keys to these stand-ins.
const keys: unknown[][] = [];
vi.mock('@tanstack/react-query', async (load) => ({
  ...((await load()) as object),
  useInfiniteQuery: (options: { queryKey: unknown[] }) => {
    keys.push(options.queryKey);
    return {};
  },
  useQueries: ({ queries }: { queries: { queryKey: unknown[] }[] }) =>
    queries.map((query) => {
      keys.push(query.queryKey);
      return {};
    }),
}));

describe("the console's own reads", () => {
  it("are keyed by the client's language, like useRoute, so a language switch reads again", () => {
    let language = 'en';
    const api = createClient({ baseUrl: 'http://api', getLocale: () => language });
    const read = () => {
      keys.length = 0;
      usePagedRoute(api, listAudit, { limit: 50 });
      useVersionContents(api, drafting);
      return keys.map((key) => key.includes(language));
    };
    expect(read().every(Boolean)).toBe(true);
    language = 'es';
    expect(read().every(Boolean)).toBe(true);
    expect(keys[0]).toEqual(['GET', listAudit.path, { query: { limit: 50 } }, 'es', 'pages']);
    expect(keys[1]?.slice(0, 2)).toEqual(['GET', getContentVersion.path]);
  });
});
