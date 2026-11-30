import { workbenchApi } from '@buffcore/contracts/workbench';
import { brandApprovalRoute } from '../commands/ui/approve.ts';
import { mergeRoutes } from '../commands/ui/merge-route.ts';
import type { Start } from '../commands/ui/runner.ts';
import { createUiServer, listenLocal } from '../commands/ui/server.ts';
import { type SnapshotEvidence, writeSnapshotEvidence } from '../commands/ui/snapshot-evidence.ts';
import { Stack } from '../commands/ui/stack.ts';
import { child, git } from './change-environment-fixture.ts';
import { SnapshotRunner as Runner } from './snapshot-runner.ts';

export const evidence = (
  root: string,
  result: 'passed' | 'failed' = 'passed',
): SnapshotEvidence => ({
  version: 1,
  commit: git(root, 'rev-parse', 'main'),
  result,
  at: new Date().toISOString(),
});
export const prove = (root: string) => writeSnapshotEvidence(root, evidence(root));
export const deploy = {
  id: 'deploy',
  server: {
    destination: 'owner@product.example',
    addressKind: 'domain',
    address: 'product.example',
  },
};

export async function studio(root: string, start: Start = () => child()) {
  const runner = new Runner(root, start);
  const options = {
    token: 'fixture',
    product: 'Fixture',
    runner,
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    script: async () => '',
    plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
    routes: [brandApprovalRoute(root), ...mergeRoutes(root)],
  };
  const server = createUiServer(options);
  const port = await listenLocal(server, 0);
  return {
    runner,
    options,
    post: (path: string, body: unknown) =>
      fetch(`http://127.0.0.1:${port}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', [workbenchApi.tokenHeader]: 'fixture' },
        body: JSON.stringify(body),
      }),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
