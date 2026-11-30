import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { join } from 'node:path';
import type { Viewer } from '@buffcore/contracts/workbench';
import { recordVersion } from '../commands/prototype/versions.ts';
import { agentsRoute } from '../commands/ui/agents-route.ts';
import type { HostApproval } from '../commands/ui/approval-authority.ts';
import { brandApprovalRoute } from '../commands/ui/approve.ts';
import type { HostSave, SaveConfiguration } from '../commands/ui/host-save.ts';
import { levelRoute } from '../commands/ui/level-route.ts';
import { Runner } from '../commands/ui/runner.ts';
import { saveRoute } from '../commands/ui/save-route.ts';
import { createUiServer, listenLocal } from '../commands/ui/server.ts';
import { Stack } from '../commands/ui/stack.ts';
import { clearProducts, commit, git, product, put } from './autopilot-fixture.ts';
import { brandDesign } from './brand-fixture.ts';

export const viewer: Viewer = {
  name: 'Verified Person',
  email: 'verified@example.test',
  role: 'owner',
  rights: 'all',
  own: true,
};
const servers: Server[] = [];
export async function clearHostSaves() {
  for (const server of servers.splice(0))
    await new Promise<void>((done) => server.close(() => done()));
  clearProducts();
}
export async function hostSaveFixture(
  save?: HostSave,
  configuration: SaveConfiguration & { approval?: HostApproval } = {},
) {
  const root = product('auto');
  const server = createUiServer({
    product: 'Fixture',
    script: async () => '',
    signIn: async () => ({ viewer }),
    save,
    ...configuration,
    runner: new Runner(root),
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    routes: [saveRoute(root), levelRoute(root), agentsRoute(root), brandApprovalRoute(root)],
  });
  servers.push(server);
  const port = await listenLocal(server, 0);
  const call = async (path: string, body: unknown) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: 'POST',
      headers: { origin: `http://127.0.0.1:${port}` },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  return {
    root,
    call,
    reviewed: async (body: { step: string; files?: string[] }) => {
      const preview = await call('/api/save', { ...body, files: body.files ?? ['plan/brief.md'] });
      return preview.body.fingerprint
        ? call('/api/save', {
            ...body,
            files: preview.body.preview,
            fingerprint: preview.body.fingerprint,
          })
        : preview;
    },
    server,
    head: () => git(root, 'rev-parse', 'HEAD'),
    read: (path: string) => readFileSync(join(root, path), 'utf8'),
    put: (path: string, text: string) => put(root, path, text),
  };
}
export async function prototypeRecord(root: string) {
  put(
    root,
    'plan/changes/C-001-notes.md',
    '---\nid: C-001\ntitle: Notes\nmilestone: First\ntype: feature\ntouches: {}\ndoneWhen: [pnpm test]\n---\nNotes.\n',
  );
  const source = commit(root);
  put(
    root,
    `prototype/snapshots/${source}/report.json`,
    JSON.stringify({
      commit: source,
      createdAt: new Date().toISOString(),
      dirty: false,
      design: brandDesign,
      scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
      problems: [],
    }),
  );
  put(root, `prototype/snapshots/${source}/data.json`, '{"records":[],"relationships":[]}');
  commit(root);
  await recordVersion(root, 'C-001', 'First draft');
}
