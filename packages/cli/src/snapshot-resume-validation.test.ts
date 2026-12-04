import { once } from 'node:events';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { testEnv } from '@buffcore/server/testing';
import { themes } from '@buffcore/tokens';
import { afterEach, expect, it, vi } from 'vitest';
import type { SnapshotReport } from './commands/prototype/report.ts';
import { snapshotProgressDirectory, validationDirectory } from './commands/prototype/validation.ts';
import { checkAfterMerge, postMergeRun } from './commands/ui/post-merge.ts';
import { startChild } from './commands/ui/runner.ts';
import { writeBrand } from './test/brand-fixture.ts';
import { clearProducts, commit, git, product, put } from './test/change-environment-fixture.ts';
import { chromiumInstalled, smallScenes } from './test/prototype-browser.ts';
import { studio } from './test/snapshot-evidence-fixture.ts';

afterEach(clearProducts);

function snapshotFiles(dir: string) {
  return readdirSync(dir)
    .sort()
    .map((name) => {
      const bytes = readFileSync(join(dir, name));
      if (name !== 'report.json') return [name, bytes];
      const report = JSON.parse(bytes.toString()) as SnapshotReport;
      // A resumed picture keeps its broad binding. Compare its actual pixels and report coverage.
      return [
        name,
        {
          ...report,
          createdAt: '',
          scenes: report.scenes.map((scene) => ({ ...scene, fingerprint: undefined })),
        },
      ];
    });
}

it.skipIf(!chromiumInstalled).each([false, true])(
  'real validation child keeps the gate closed until complete (source changes: %s)',
  async (changeSource) => {
    const { root } = product();
    const scenes = smallScenes(['app', 'app']);
    put(root, 'buffcore.config.ts', 'export default { locales: ["en"] };');
    put(root, 'prototype/scenes.ts', `export default ${JSON.stringify(scenes)};`);
    put(root, 'prototype/data/examples.ts', 'export const examples = [{ id: "one" }];');
    writeBrand(root, 'neutral', { ...themes.neutral, key: 'fixture' });
    const html = `<!doctype html><html><div id="root"><div style="width:40px;height:40px"></div></div><script>
const params = new URLSearchParams(location.search);
document.documentElement.lang = params.get('locale');
document.querySelector('#root div').style.background = params.get('key') === 'fu1-1' ? '#274460' : '#354c2d';
</script></html>`;
    put(root, 'app/package.json', '{}');
    put(root, 'app/src/prototype/views.ts', 'export const V = () => null;');
    put(root, 'app/index.html', html);

    const requested = new Set<string>();
    let stopped = true;
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const key = url.searchParams.get('key');
      if (!key) return response.end('Ready');
      if (key === 'fu1-1') {
        if (stopped) return;
        if (changeSource && !requested.has(key)) put(root, 'src/app.ts', 'export default {};');
      }
      requested.add(key);
      response.setHeader('content-type', 'text/html');
      response.end(html);
    });
    const controller = new AbortController();
    let workbench: Awaited<ReturnType<typeof studio>> | undefined;
    let run: ReturnType<typeof checkAfterMerge> | undefined;
    try {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const { port } = server.address() as AddressInfo;
      const env = { ...testEnv(), APE_APP_URL: `http://127.0.0.1:${port}` };
      put(
        root,
        '.env',
        Object.entries(env)
          .map(([key, value]) => `${key}=${value}`)
          .join('\n'),
      );
      const head = commit(root);
      const done = { ok: true as const, commit: head };
      const target = join(
        validationDirectory(root, head),
        git(root, 'rev-parse', '--short', 'HEAD'),
      );
      const progress = snapshotProgressDirectory(root, '');
      workbench = await studio(root, startChild);
      run = checkAfterMerge(root, done, undefined, controller.signal, undefined, []);
      await Promise.race([
        vi.waitFor(() => expect(existsSync(join(progress, '0', 'result.json'))).toBe(true), {
          timeout: 35_000,
        }),
        run.then((result) => {
          throw new Error(`Snapshot ended early: ${JSON.stringify(result)}`);
        }),
      ]);
      expect(existsSync(target)).toBe(false);
      expect((await postMergeRun(root, {}))?.state).toBe('failed');
      controller.abort();
      expect(await run).toMatchObject({ ok: false });
      expect((await postMergeRun(root, {}))?.state).toBe('failed');
      expect(existsSync(join(progress, '0', 'result.json'))).toBe(true);

      stopped = false;
      requested.clear();
      const result = await checkAfterMerge(root, done, undefined, undefined, undefined, []);
      expect([...requested]).toEqual(['fu1-1']);
      expect(existsSync(progress)).toBe(false);
      if (changeSource) {
        expect(result).toMatchObject({ ok: false });
        expect(existsSync(target)).toBe(false);
        expect((await postMergeRun(root, {}))?.state).toBe('failed');
      } else {
        expect(result).toMatchObject(done);
        const report = JSON.parse(readFileSync(join(target, 'report.json'), 'utf8'));
        expect(report.scenes.map((scene: { key: string }) => scene.key)).toEqual([
          'fu1-0',
          'fu1-1',
        ]);
        expect((await postMergeRun(root, {}))?.state).toBe('passed');
        const continued = snapshotFiles(target);
        requested.clear();
        expect(
          await checkAfterMerge(root, done, undefined, undefined, undefined, []),
        ).toMatchObject(done);
        expect([...requested].sort()).toEqual(['fu1-0', 'fu1-1']);
        expect(snapshotFiles(target)).toEqual(continued);
      }
    } finally {
      controller.abort();
      await run?.catch(() => {});
      await workbench?.close();
      server.close();
      server.closeAllConnections();
    }
  },
  120_000,
);
