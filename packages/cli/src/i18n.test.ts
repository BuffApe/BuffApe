// `ape i18n check` and Content › Translations count strings with one function. The playground is
// the reference: the route's numbers match what the command reports for it, with and without gaps.

import { coverageRoutes } from '@buffcore/modules/content';
import { closeAuth } from '@buffcore/modules/identity';
import { type Composition, defineModule } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkReport, i18n } from './commands/i18n.ts';
import { findRoot, loadComposition } from './project.ts';

/** The playground's modules serving the translations route: from the manifest, or added here until it is. */
function withCoverage(modules: Composition['modules']): Composition['modules'] {
  const served = (m: Composition['modules'][number]) =>
    m.routes?.some(({ route }) => route.name === 'read_coverage');
  return modules.map((m) =>
    m.key === 'content' && !served(m)
      ? { ...m, routes: [...(m.routes ?? []), ...coverageRoutes] }
      : m,
  );
}

/** Strings with a gap, a broken placeholder and a stray key in Spanish. */
const gaps = defineModule({
  key: 'gaps',
  description: 'Strings with gaps.',
  catalog: {
    en: { 'gaps.hello': 'Hello {name}', 'gaps.bye': 'Bye', 'gaps.many': '{n} things' },
    es: { 'gaps.hello': 'Hola {nombre}', 'gaps.extra': 'Sobra' },
  },
});

describe('the playground', () => {
  let playground: Composition;
  let t: TestApp;
  const strings = async (query = '') => {
    const res = await t.server.inject({
      url: `/v1/admin/content/translations${query}`,
      headers: actAs({ kind: 'operator', id: crypto.randomUUID(), roles: ['owner'] }),
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json().languages[0].strings;
  };

  const start = async (composition: Composition) => {
    t = await createTestApp({
      modules: withCoverage(composition.modules),
      product: composition.product,
      ...(composition.settings ? { settings: composition.settings } : {}),
      ...(composition.catalogs ? { catalogs: composition.catalogs } : {}),
    });
  };

  beforeAll(async () => {
    playground = await loadComposition(findRoot());
  }, 60_000);
  afterEach(async () => {
    await closeAuth(t.app);
    await t.close();
  }, 60_000);
  afterAll(() => {
    vi.restoreAllMocks();
    process.exitCode = 0;
  });

  it('is complete in Spanish for the command and for the route, with the same total', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await i18n('check');
    const [line] = log.mock.calls.at(-1) ?? [];
    expect(process.exitCode).toBe(0);
    const total = Number(/^All (\d+) strings are complete in es\.$/.exec(String(line))?.[1]);
    expect(total).toBeGreaterThan(50);

    await start(playground);
    expect(await strings()).toEqual({ total, missing: 0, broken: 0, unused: 0, problems: [] });
  }, 60_000);

  it('reports the same problems when Spanish has gaps', async () => {
    const composition = { ...playground, modules: [...playground.modules, gaps] };
    const { lines, blocking } = checkReport(composition);
    expect(blocking).toBe(3);
    expect(lines).toEqual([
      expect.stringMatching(/^placeholders es\s+gaps\.hello {2}\(expected \{name\}\)$/),
      expect.stringMatching(/^missing\s+es\s+gaps\.bye$/),
      expect.stringMatching(/^missing\s+es\s+gaps\.many$/),
      expect.stringMatching(/^unused\s+es\s+gaps\.extra {2}\(not in the English source\)$/),
      '\n3 problem(s) in es.',
    ]);

    await start(composition);
    const es = await strings();
    expect(es).toMatchObject({ missing: 2, broken: 1, unused: 1 });
    // The route lists the same keys, in the same order, as the command prints.
    expect(
      es.problems.map((p: { key: string; problem: string }) => `${p.problem} ${p.key}`),
    ).toEqual(lines.slice(0, 4).map((l) => l.replace(/^(\w+)\s+es\s+(\S+).*$/, '$1 $2')));
  }, 60_000);
});

describe('a message the runtime cannot render', () => {
  it('is an invalid line that fails the check, with the runtime’s own error', async () => {
    const broken = defineModule({
      key: 'broken',
      description: 'A message with a brace left open, and angle brackets that are plain text.',
      catalog: {
        en: { 'broken.open': 'Open {name', 'broken.note': 'Use <this server>' },
        es: { 'broken.open': 'Abre {name}', 'broken.note': 'Usa <este servidor>' },
      },
    });
    const playground = await loadComposition(findRoot());
    const { lines, blocking } = checkReport({
      ...playground,
      modules: [...playground.modules, broken],
    });
    expect(blocking).toBe(1);
    expect(lines).toEqual([
      expect.stringMatching(
        /^invalid\s+en\s+broken\.open {2}\(SyntaxError: EXPECT_ARGUMENT_CLOSING_BRACE\)$/,
      ),
      '\n1 problem(s) in es.',
    ]);
  }, 60_000);
});

describe('ape i18n extract', () => {
  afterAll(() => {
    vi.restoreAllMocks();
    process.exitCode = 0;
  });

  it('finds every key the code uses in a catalog: the server’s, the console’s or the app’s', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await i18n('extract');
    const said = log.mock.calls.map((c) => String(c[0]));
    expect(said).toEqual([
      expect.stringMatching(/^\d+ keys used in code; \d+ in the English catalogs\.$/),
    ]);
    expect(process.exitCode).toBe(0);
  }, 60_000);
});
