import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { usageReply } from '@buffcore/contracts/workbench';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { UiRequest, UiRoute } from './commands/ui/routes.ts';
import { usageRoutes } from './commands/ui/usage-route.ts';
import { usageAnswer } from './commands/usage.ts';
import { askUsageInTerminal, sampleLines } from './commands/usage-terminal-ask.ts';
import { readState } from './community-state.ts';
import { resetUsageSender } from './usage.ts';
import { eventsListUrl, putOffUsage, usageAskDue } from './usage-ask.ts';
import { readLog } from './usage-log.ts';

// A home no test ever reaches: the sender's timer is cleared after each test.
const env = (extra: NodeJS.ProcessEnv = {}) => ({
  APE_COMMUNITY_URL: 'http://127.0.0.1:9',
  ...extra,
});
let home = '';
let clock = new Date('2026-12-12T10:00:00.000Z');
const options = (extra: NodeJS.ProcessEnv = {}) => ({ env: env(extra), home, now: () => clock });
const quiet = { print: () => {} };
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'ape-usage-ask-'));
  clock = new Date('2026-12-12T10:00:00.000Z');
  return () => rmSync(home, { recursive: true, force: true });
});
afterEach(() => resetUsageSender());

describe('when the ask shows', () => {
  it('asks before any answer, returns once a week after "Not now", then never', () => {
    expect(usageAskDue(options())).toBe(true);
    putOffUsage(options());
    clock = new Date(clock.getTime() + 6 * DAY);
    expect(usageAskDue(options())).toBe(false);
    clock = new Date(clock.getTime() + DAY);
    expect(usageAskDue(options())).toBe(true);
    putOffUsage(options());
    clock = new Date(clock.getTime() + 365 * DAY);
    expect(usageAskDue(options())).toBe(false);
    expect(readState(home).usageLater).toHaveLength(2);
    expect(readState(home).usage).toBeNull();
  });

  it('never asks once answered anywhere', () => {
    usageAnswer('off', { home, ...quiet });
    expect(usageAskDue(options())).toBe(false);
  });

  it.each([{ DO_NOT_TRACK: '1' }, { APE_USAGE: '0' }, { CI: 'true' }, { APE_COMMUNITY_URL: '' }])(
    'hides the ask while %o is set',
    (extra) => {
      expect(usageAskDue(options(extra))).toBe(false);
    },
  );

  it('links the list of events at this release', () => {
    expect(eventsListUrl()).toMatch(/\/blob\/v\d+\.\d+\.\d+.*\/docs\/EVENTS_LIST\.md$/);
  });
});

describe('the studio routes (C8)', () => {
  const route = (method: 'GET' | 'POST', path = '/api/usage', extra: NodeJS.ProcessEnv = {}) =>
    usageRoutes(options(extra)).find((r) => r.method === method && r.path === path) as UiRoute;
  const call = (r: UiRoute, body?: unknown, hosted = false) =>
    r.handle({ body: async () => body ?? {}, hosted } as unknown as UiRequest);

  it('answers the ask with the sample, and "Not now" puts it off', async () => {
    const first = usageReply.parse((await call(route('GET'))).body);
    expect(first).toMatchObject({ ask: true, answer: null });
    expect(first.sample.map((event) => event.name)).toEqual([
      'studio_opened',
      'preview_started',
      'change_merged',
    ]);
    const later = usageReply.parse((await call(route('POST'), { action: 'later' })).body);
    expect(later).toMatchObject({ ask: false, answer: null });
    expect((await call(route('GET', '/api/usage', { CI: '1' }))).body).toMatchObject({
      ask: false,
      off: ['CI'],
    });
    expect((await call(route('GET'), undefined, true)).body).toMatchObject({ ask: false });
  });

  it('records the studio events it allows, as studio, and only with the yes', async () => {
    const event = route('POST', '/api/usage/event');
    expect(event.own).toBe(true);
    const place = { name: 'place_opened', props: { place: 'brief' } };
    expect((await call(event, place)).status).toBe(202);
    expect(readLog(home)).toEqual([]);
    usageAnswer('on', { home, ...quiet });
    const sent = [
      place,
      { name: 'error_shown', props: { area: 'agent', code: 'timeout' } },
      { name: 'update_notice', props: { action: 'opened', from: '0.8.1', to: '0.8.2' } },
      { name: 'update_notice', props: { action: 'skipped', from: '0.8.1', to: '0.8.2' } },
      { name: 'update_notice', props: { action: 'upgrade_started', from: '0.8.1', to: '0.8.2' } },
    ];
    for (const body of sent) expect((await call(event, body)).status).toBe(202);
    expect(readLog(home).map(({ name, props }) => ({ name, props }))).toEqual(
      sent.map(({ name, props }) => ({ name, props: { surface: 'studio', ...props } })),
    );
    for (const bad of [
      { name: 'place_opened', props: { place: 'somewhere' } },
      { name: 'error_shown', props: { area: 'agent', code: 'timeout', message: 'x' } },
      { name: 'install_merged', props: { from: '00000000-0000-4000-8000-000000000000' } },
    ])
      expect((await call(event, bad)).status).toBe(400);
    expect(readLog(home)).toHaveLength(sent.length);
    expect((await call(event, place, true)).status).toBe(409);
  });

  it('exports the whole log, as `ape usage log --json` prints it', async () => {
    usageAnswer('on', { home, ...quiet });
    await call(route('POST', '/api/usage/event'), {
      name: 'place_opened',
      props: { place: 'plan' },
    });
    const log = route('GET', '/api/usage/log');
    expect((await call(log)).body).toEqual(readLog(home));
    expect((await call(log, undefined, true)).body).toEqual([]);
  });
});

describe("ape create's question", () => {
  const tty = (text?: string) => {
    const input = Object.assign(new PassThrough(), { isTTY: true });
    const output = Object.assign(new PassThrough(), { isTTY: true });
    let shown = '';
    output.on('data', (chunk) => {
      shown += chunk;
    });
    if (text !== undefined) input.end(text);
    return { input, output, shown: () => shown };
  };

  it.each([
    ['y\n', 'on'],
    ['n\n', 'off'],
    ['\n', 'off'],
  ] as const)('answers %j as %s, and that answer covers the studio too', async (text, answer) => {
    const io = tty(text);
    await askUsageInTerminal({ ...options(), ...io });
    expect(readState(home).usage).toBe(answer);
    expect(io.shown()).toContain(sampleLines()[0]);
    expect(usageAskDue(options())).toBe(false);
    expect((await usageRoutes(options())[0]?.handle({} as UiRequest))?.body).toMatchObject({
      ask: false,
      answer,
    });
  });

  it('a studio answer covers the terminal', async () => {
    const r = usageRoutes(options()).find((x) => x.method === 'POST' && x.path === '/api/usage');
    await r?.handle({ body: async () => ({ action: 'on' }) } as unknown as UiRequest);
    const io = tty('n\n');
    await askUsageInTerminal({ ...options(), ...io });
    expect(io.shown()).toBe('');
    expect(readState(home).usage).toBe('on');
  });

  it('never asks or blocks without a TTY, for an agent, or in CI', async () => {
    const piped = { input: new PassThrough(), output: new PassThrough() };
    await askUsageInTerminal({ ...options(), ...piped });
    await askUsageInTerminal({ ...options({ APE_SURFACE: 'agent' }), ...tty() });
    await askUsageInTerminal({ ...options({ CI: '1' }), ...tty() });
    expect(readState(home).usage).toBeNull();
  });

  it('records nothing when the input closes before an answer', async () => {
    await askUsageInTerminal({ ...options(), ...tty('') });
    expect(readState(home).usage).toBeNull();
  });
});
