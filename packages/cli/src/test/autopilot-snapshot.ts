import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { SnapshotHint } from '../commands/prototype/report.ts';
import { createUiServer } from '../commands/ui/server.ts';
import { Stack } from '../commands/ui/stack.ts';
import { studioState } from '../commands/ui/studio-state.ts';
import { git, put } from './autopilot-fixture.ts';
import { brandDesign } from './brand-fixture.ts';
import { SnapshotRunner as Runner } from './snapshot-runner.ts';

export function freshSnapshot(root: string, validationCommit?: string, hints?: SnapshotHint[]) {
  const source = git(root, 'rev-parse', 'HEAD');
  // Named as `ape prototype snapshot` names it: the short hash, in the folder and in the report.
  const short = git(root, 'rev-parse', '--short', 'HEAD');
  const folder = validationCommit
    ? `.ape/validation/${validationCommit}`
    : `prototype/snapshots/${short}`;
  put(
    root,
    `${folder}/report.json`,
    JSON.stringify({
      commit: short,
      createdAt: new Date().toISOString(),
      dirty: false,
      design: brandDesign,
      scenes: [{ key: 'home', screenshots: { light: 'home.png' } }],
      problems: [],
      hints,
    }),
  );
  put(root, `${folder}/data.json`, '{"records":[],"relationships":[]}');
  return {
    code: 0,
    json: { ok: true, folder, commit: source, scene: null, remade: false, problems: [] },
  };
}

type Outcome = { code: number; json: unknown; stderr?: string };
type Snapshot = (root: string, validationCommit?: string) => Outcome | Promise<Outcome>;

function snapshotChild(root: string, snapshot: Snapshot, validationCommit?: string): ChildProcess {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  }) as unknown as ChildProcess;
  setImmediate(() => {
    void Promise.resolve(snapshot(root, validationCommit)).then((result) => {
      child.stdout?.emit('data', JSON.stringify(result.json));
      if (result.stderr) child.stderr?.emit('data', result.stderr);
      child.emit('close', result.code);
    });
  });
  return child;
}

/** A real studio Runner and server registration; only the snapshot child is a fixture. */
export function snapshotStudio(root: string, snapshot: Snapshot = freshSnapshot) {
  const calls: string[][] = [];
  const environments: NodeJS.ProcessEnv[] = [];
  const stopped: ChildProcess[] = [];
  const runner = new Runner(
    root,
    (spec, cwd) => {
      calls.push(spec.args);
      environments.push(spec.environment ?? {});
      return snapshotChild(cwd, snapshot, spec.validationCommit);
    },
    Date.now,
    (child) => {
      stopped.push(child);
    },
  );
  const stack = new Stack(root, {
    app: 'http://192.0.2.1:5100',
    admin: 'http://192.0.2.1:5101',
    api: 'http://192.0.2.1:5102',
  });
  const options = {
    token: 'fixture',
    product: 'Fixture',
    script: async () => '',
    stack,
    runner,
    plan: () => ({ changes: [], seeds: [], prototypeHome: true }),
  };
  const server = createUiServer(options);
  return {
    runner,
    calls,
    environments,
    stopped,
    stack,
    state: studioState(root, options, async () => []),
    close: () => server.emit('close'),
  };
}
