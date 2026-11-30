import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { PassThrough } from 'node:stream';
import { expect, it } from 'vitest';
import { sceneTimeoutSeconds } from './commands/prototype/scene-render.ts';
import { commandFor, STUDIO_SCENE_TIMEOUT_SECONDS } from './commands/ui/commands.ts';
import type { Start } from './commands/ui/runner.ts';
import { PROBE_KEEP_MS, type Probe, Stack } from './commands/ui/stack.ts';

const urls = {
  api: 'http://127.0.0.1:1/api',
  admin: 'http://127.0.0.1:1/admin',
  app: 'http://127.0.0.1:1/app',
};

it('the studio gives every scene the longer limit, in a form the command accepts', () => {
  const args = commandFor('snapshot', { seeds: [], changes: [] })?.args ?? [];
  const at = args.indexOf('--scene-timeout');
  expect(at).toBeGreaterThan(-1);
  expect(args[at + 1]).toBe(String(STUDIO_SCENE_TIMEOUT_SECONDS));
  expect(STUDIO_SCENE_TIMEOUT_SECONDS).toBeGreaterThanOrEqual(90);
  // The change's own scenes are drawn first.
  expect(args).toContain('--own-first');
  expect(sceneTimeoutSeconds(args[at + 1] as string)).toBe(STUDIO_SCENE_TIMEOUT_SECONDS);
});

const unused = (() => {
  throw new Error('not started');
}) as never;
/** A child the test ends by hand. */
function fakeChild() {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    exitCode: null as number | null,
    pid: undefined,
  });
  return Object.assign(child, {
    finish: (code: number) => {
      child.exitCode = code;
      child.emit('close', code);
    },
  });
}
/** A probe whose answers the test can hold back, then release. */
function heldProbe() {
  const state = { up: true, hold: false, waiting: [] as Array<(up: boolean) => void> };
  const probe: Probe = (_url) =>
    state.hold
      ? new Promise<boolean>((resolve) => state.waiting.push(resolve))
      : Promise.resolve(state.up);
  const release = (up: boolean) => {
    for (const resolve of state.waiting.splice(0)) resolve(up);
  };
  return { state, probe, release };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

it('one missed probe shows as a miss at once, but Take stays offered until the keep passes', async () => {
  let clock = 1_000_000;
  const { state, probe } = heldProbe();
  const stack = new Stack(tmpdir(), urls, unused, probe, unused, () => clock);
  await stack.check();
  expect(stack.info()).toMatchObject({
    state: 'running',
    answers: { api: true, admin: true, app: true },
    appRecent: true,
  });
  state.up = false;
  clock += 3_000;
  await stack.check();
  // What is shown never lags: the answers and the state are the probes' own.
  expect(stack.info().answers).toEqual({ api: false, admin: false, app: false });
  expect(stack.info().state).toBe('stopped');
  expect(stack.info().appRecent).toBe(true);
  clock += PROBE_KEEP_MS;
  await stack.check();
  expect(stack.info().appRecent).toBe(false);
});

it('a fresh read, as a click makes, drops the kept answer at once', async () => {
  let clock = 1_000_000;
  const { state, probe } = heldProbe();
  const stack = new Stack(tmpdir(), urls, unused, probe, unused, () => clock);
  await stack.check();
  state.up = false;
  clock += 1_000;
  await stack.refresh();
  expect(stack.info().appRecent).toBe(false);
});

it('after ape stop the stack reads stopped at once, whatever a poll in flight saw before', async () => {
  const stop = fakeChild();
  const { state, probe, release } = heldProbe();
  const stack = new Stack(tmpdir(), urls, (() => stop) as unknown as Start, probe, unused);
  await stack.check();
  expect(stack.info().state).toBe('running');
  // A poll begins while the servers are still up, and is slow to answer.
  state.hold = true;
  const late = stack.check();
  state.hold = false;
  stack.end();
  state.up = false;
  stop.finish(0);
  await settle();
  expect(stack.info()).toMatchObject({ state: 'stopped', appRecent: false });
  release(true);
  await late;
  expect(stack.info()).toMatchObject({
    state: 'stopped',
    answers: { api: false, admin: false, app: false },
    appRecent: false,
  });
});

it('a poll in flight when a studio is released or starts the servers cannot write over it', async () => {
  const child = fakeChild();
  const { state, probe, release } = heldProbe();
  const stack = new Stack(tmpdir(), urls, (() => child) as unknown as Start, probe, unused);
  state.hold = true;
  const beforeRelease = stack.check();
  stack.release();
  state.hold = false;
  state.up = false;
  release(true);
  await beforeRelease;
  expect(stack.info().answers).toBeUndefined();
  expect(stack.info().appRecent).toBeUndefined();
  // The same for a start: its fresh read says down, and the older poll's up is dropped.
  state.hold = true;
  const beforeStart = stack.check();
  state.hold = false;
  stack.begin();
  await settle();
  expect(stack.info().answers).toEqual({ api: false, admin: false, app: false });
  release(true);
  await beforeStart;
  expect(stack.info().answers).toEqual({ api: false, admin: false, app: false });
  expect(stack.info().appRecent).toBe(false);
});
