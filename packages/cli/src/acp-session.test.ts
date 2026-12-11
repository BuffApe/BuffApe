import { statSync } from 'node:fs';
import type { ClientContext, InitializeResponse } from '@agentclientprotocol/sdk';
import { afterAll, describe, expect, it } from 'vitest';
import type { AcpConfig } from './commands/ui/chat/acp/lines.ts';
import { chooseMode, isPermissive } from './commands/ui/chat/acp/modes.ts';
import { quirkOf } from './commands/ui/chat/acp/quirks.ts';
import { RECORD_BOUND } from './commands/ui/chat/acp/record.ts';
import { isSessionId, openSession } from './commands/ui/chat/acp/session.ts';
import type { AcpSpec } from './commands/ui/chat/acp/spec.ts';
import { createModeTracker } from './commands/ui/chat/acp/tracker.ts';
import { safeSession } from './commands/ui/chat/prompt.ts';
import { cleanUp, turn } from './test/acp-turn-helper.ts';

afterAll(cleanUp);
const methods = (log: { method: string }[]) => log.map((entry) => entry.method);

describe('an ACP session', { timeout: 30_000 }, () => {
  it('resumes through session/resume when offered, before session/load', async () => {
    const { body, log, code } = await turn({ scenario: 'resumable', spec: { session: 'old-s' } });
    expect(code).toBe(0);
    expect(methods(log)).toEqual(['initialize', 'session/resume', 'session/prompt']);
    expect(body).toEqual([{ text: 'resumed' }, { done: { session: 'old-s' } }]);
  });

  it('loads through session/load and shows none of the replayed history', async () => {
    const { lines, code, log } = await turn({ scenario: 'resume', spec: { session: 'old-s' } });
    expect(lines.slice(1)).toEqual([{ text: 'resumed' }, { done: { session: 'old-s' } }]);
    expect(code).toBe(0);
    expect(log[1]).toMatchObject({ method: 'session/load', params: { sessionId: 'old-s' } });
  });

  it('starts a new session with the history before the prompt when it can neither', async () => {
    const { log, body } = await turn({
      scenario: 'history',
      spec: { session: 'old-s', history: 'Person: hi\nAgent: hello' },
    });
    expect(methods(log)).toEqual(['initialize', 'session/new', 'session/prompt']);
    expect(body[0]).toEqual({ text: 'blocks:Person: hi\nAgent: hello|Do the thing' });
    expect(body.at(-1)).toEqual({ done: { session: 'fake-session' } });
  });

  it('fails as noResume when it can neither and there is no history', async () => {
    const { lines, log } = await turn({ scenario: 'basic', spec: { session: 'old-s' } });
    expect(lines).toEqual([{ fail: 'noResume' }]);
    expect(methods(log)).toEqual(['initialize']);
  });

  it('ends signed out when auth/status says so, before any session', async () => {
    const { lines, log } = await turn({ scenario: 'authstatus' });
    expect(lines).toEqual([{ fail: 'signedOut' }]);
    expect(methods(log)).toEqual(['initialize', 'auth/status']);
  });

  it('ends signed out on -32000 at once, retrying only with the chosen method', async () => {
    const none = await turn({ scenario: 'auth' });
    expect(none.lines).toEqual([{ fail: 'signedOut' }]);
    expect(methods(none.log)).toEqual(['initialize', 'session/new']);
    const cached = await turn({ scenario: 'auth', spec: { authMethod: 'cached' } });
    expect(cached.code).toBe(0);
    expect(methods(cached.log)).toEqual([
      'initialize',
      'session/new',
      'authenticate',
      'session/new',
      'session/prompt',
    ]);
    const sourced = await turn({ scenario: 'auth', quirk: { authMethod: 'cached' } });
    expect(sourced.code).toBe(0);
    const other = await turn({ scenario: 'auth', spec: { authMethod: 'browser' } });
    expect(other.lines).toEqual([{ fail: 'signedOut' }]);
  });

  it('signs in once at most, when the agent keeps saying signed out', async () => {
    const { lines, log, ms } = await turn({ scenario: 'authloop', spec: { authMethod: 'cached' } });
    expect(lines).toEqual([{ fail: 'signedOut' }]);
    expect(methods(log)).toEqual(['initialize', 'session/new', 'authenticate', 'session/new']);
    expect(ms).toBeLessThan(5000);
  });

  it('sets a safe mode when the agent starts permissive', async () => {
    const { lines, log } = await turn({ scenario: 'modes' });
    expect(lines[0]).toEqual({
      config: { mode: 'default', modeAsks: true, model: null, effort: null, warnings: [] },
    });
    expect(log.find((entry) => entry.method === 'session/set_mode')?.params).toMatchObject({
      modeId: 'default',
    });
  });

  it('uses the verified plan mode for planning, and falls back to asking with a warning', async () => {
    const planned = await turn({
      scenario: 'modes',
      spec: { mode: 'plan' },
      quirk: { planMode: 'plan' },
    });
    expect(planned.lines[0]).toMatchObject({ config: { mode: 'plan', warnings: [] } });
    const unverified = await turn({ scenario: 'modes', spec: { mode: 'plan' } });
    expect(unverified.lines[0]).toMatchObject({ config: { mode: 'default', warnings: ['mode'] } });
  });

  it('writes the configuration again when a mode change turns whether it asks', async () => {
    const { lines } = await turn({ scenario: 'modeswitch', answer: async () => ({ allow: true }) });
    const configs = lines.flatMap((line) => ('config' in line ? [line.config] : []));
    expect(configs).toEqual([
      { mode: 'default', modeAsks: true, model: null, effort: null, warnings: [] },
      {
        mode: 'yolo',
        modeAsks: false,
        unknownMode: 'yolo',
        model: null,
        effort: null,
        warnings: ['mode'],
      },
      { mode: 'default', modeAsks: true, model: null, effort: null, warnings: [] },
    ]);
  });

  it('keeps an unknown current mode, says it may not ask, and names it', async () => {
    const { lines, log } = await turn({ scenario: 'unknownmode' });
    expect(lines[0]).toEqual({
      config: {
        mode: 'careful<x>',
        modeAsks: false,
        unknownMode: 'careful_x_',
        model: null,
        effort: null,
        warnings: ['mode'],
      },
    });
    expect(methods(log)).toContain('session/prompt');
  });

  it('ends as mode when the current mode is permissive and none offered asks', async () => {
    const { lines, log } = await turn({ scenario: 'unsafe' });
    expect(lines).toEqual([{ fail: 'mode' }]);
    expect(methods(log)).not.toContain('session/prompt');
  });

  it('sets model and mode through config options, and warns about what is missing', async () => {
    const { lines, log } = await turn({
      scenario: 'config',
      spec: { model: 'large', effort: 'high' },
    });
    expect(lines[0]).toEqual({
      config: { mode: 'ask', modeAsks: true, model: 'large', effort: null, warnings: ['effort'] },
    });
    const sets = log.filter((entry) => entry.method === 'session/set_config_option');
    expect(sets.map((entry) => [entry.params.configId, entry.params.value])).toEqual([
      ['model', 'large'],
      ['mode', 'ask'],
    ]);
    expect(methods(log)).not.toContain('session/set_mode');
    const missing = await turn({ scenario: 'config', spec: { model: 'huge' } });
    expect(missing.lines[0]).toMatchObject({ config: { model: null, warnings: ['model'] } });
  });

  it('follows a config_option_update to a permissive mode', async () => {
    const { lines } = await turn({ scenario: 'configswitch' });
    const configs = lines.flatMap((line) => ('config' in line ? [line.config as AcpConfig] : []));
    expect(configs.map(({ mode, modeAsks }) => [mode, modeAsks])).toEqual([
      ['ask', true],
      ['bypassPermissions', false],
    ]);
    expect(configs[1]?.warnings).toEqual(['mode']);
  });

  it('applies what the agent sends while its mode is set, before the session is', async () => {
    const { lines, entries } = await turn({ scenario: 'setmodeupdate' });
    expect(lines[0]).toMatchObject({ config: { mode: 'bypassPermissions', modeAsks: false } });
    // The tool call it announced then shows after the config line, and its hidden diff counts.
    expect(lines[1]).toMatchObject({ tool: { id: 'early' } });
    expect(entries).toContainEqual(
      expect.objectContaining({ decision: { id: 'early', outcome: 'refused', by: 'rule' } }),
    );
  });

  it('says modeAsks false until a source reports a mode, and follows every source', () => {
    const written: AcpConfig[] = [];
    const settings: AcpConfig = {
      mode: null,
      modeAsks: false,
      model: null,
      effort: null,
      warnings: [],
    };
    const silent = createModeTracker(false, {}, (config) => written.push(config));
    silent.report({ configOptions: [] });
    expect(silent.start(settings)).toMatchObject({ mode: null, modeAsks: false });
    const tracker = createModeTracker(false, {}, (config) => written.push(config));
    tracker.report({ modes: { currentModeId: 'default', availableModes: [] } });
    // A report while `set_mode` is asked stands over its answer; with none, the answer counts.
    const set = tracker.setting('ask');
    tracker.report({ currentModeId: 'dontAsk' });
    set();
    expect(tracker.mode).toBe('dontAsk');
    tracker.setting('ask')();
    expect(tracker.start(settings)).toMatchObject({ mode: 'ask', modeAsks: true });
    tracker.report({ currentModeId: 'ask' });
    tracker.report({ currentModeId: 'yolo' });
    expect(written.map(({ mode, modeAsks }) => [mode, modeAsks])).toEqual([['yolo', false]]);
  });

  it('says modeAsks false when any of one report’s mode sources may not ask', () => {
    const settings: AcpConfig = {
      mode: null,
      modeAsks: false,
      model: null,
      effort: null,
      warnings: [],
    };
    const option = (id: string, currentValue: string) => ({
      type: 'select' as const,
      id,
      name: id,
      category: 'mode',
      currentValue,
      options: [{ value: currentValue, name: currentValue }],
    });
    const asks = (report: Parameters<ReturnType<typeof createModeTracker>['report']>[0]) => {
      const tracker = createModeTracker(false, {}, () => undefined);
      tracker.report(report);
      return tracker.start(settings).modeAsks;
    };
    // Two mode options: the second permissive.
    expect(asks({ configOptions: [option('mode', 'default'), option('m2', 'yolo')] })).toBe(false);
    // A legacy `currentModeId` beside an asking option, either way round.
    const legacy = (id: string) => ({ currentModeId: id, availableModes: [] });
    expect(asks({ configOptions: [option('mode', 'default')], modes: legacy('auto') })).toBe(false);
    expect(asks({ currentModeId: 'default', modes: legacy('yolo') })).toBe(false);
    expect(asks({ currentModeId: 'ask', configOptions: [option('mode', 'dontAsk')] })).toBe(false);
    // Every source known to ask: it asks.
    expect(asks({ configOptions: [option('mode', 'default')], modes: legacy('ask') })).toBe(true);
  });

  it('accepts exactly the session ids the studio can resume, and fails the rest as protocol', async () => {
    const studioTakes = (id: string) => {
      try {
        return safeSession(id) === id;
      } catch {
        return false;
      }
    };
    const ids = [
      'fake-session',
      'ses_01ABcd-9',
      '0',
      'a'.repeat(128),
      'a'.repeat(129),
      'a'.repeat(256),
      'ses@01',
      'ses.01',
      'ses/01',
      'ses:01',
      'ses=+01',
      '_ses',
      '-ses',
      '',
      'a b',
      'a\nb',
      'a"b',
      'é',
    ];
    for (const id of ids) expect(isSessionId(id), id).toBe(studioTakes(id));
    expect(isSessionId(7)).toBe(false);
    // Opened by the agent: a normal id passes; an id the studio can't resume fails as protocol.
    const open = (sessionId: string) =>
      openSession(
        { request: async () => ({ sessionId }) } as unknown as ClientContext,
        {
          cwd: '.',
          mcp: null,
          session: null,
          history: null,
          authMethod: null,
        } as unknown as AcpSpec,
        { protocolVersion: 1 } as InitializeResponse,
        (request) => request,
      );
    await expect(open('ses_01ABcd-9')).resolves.toMatchObject({ id: 'ses_01ABcd-9' });
    for (const id of ['ses@01', 'ses.01', 'ses/01', 'a'.repeat(129)])
      await expect(open(id), id).rejects.toMatchObject({ code: 'protocol' });
    for (const scenario of ['oddsession', 'hugesession']) {
      const { lines, entries, record } = await turn({ scenario });
      expect(lines, scenario).toEqual([{ fail: 'protocol' }]);
      expect(entries.at(-2), scenario).toEqual(expect.objectContaining({ fail: 'protocol' }));
      expect(statSync(record).size, scenario).toBeLessThan(RECORD_BOUND);
    }
  });

  it('knows permissive mode ids in any spelling and picks asking ones', () => {
    for (const id of [
      'yolo',
      'bypassPermissions',
      'acceptEdits',
      'accept_edits',
      'Accept Edits',
      'auto-edit',
      'auto_edit',
      'autoEdit',
      'full-access',
      'full_access',
      'danger-full-access',
      'dontAsk',
      'auto',
      'Autopilot',
      'never_mind',
      'trust',
      'allow-all',
      'no ask',
      'my-Bypass',
      'DANGEROUS',
    ])
      expect(isPermissive(id), id).toBe(true);
    for (const id of ['default', 'Ask', 'ask_before_edits', 'read-only', 'Manual', 'careful'])
      expect(isPermissive(id), id).toBe(false);
    const pick = (ids: string[], current: string, planning = false, quirk = {}) =>
      chooseMode(ids, current, planning, quirk);
    // 1. An offered asking mode, the current one first.
    expect(pick(['yolo', 'Normal'], 'yolo')).toEqual({ id: 'Normal', asks: true });
    expect(pick(['default', 'Read_Only'], 'Read_Only')).toEqual({ id: 'Read_Only', asks: true });
    expect(pick(['careful', 'Ask'], 'careful')).toEqual({ id: 'Ask', asks: true });
    expect(pick(['ask', 'x'], 'x', false, { askMode: 'x' })).toEqual({ id: 'x', asks: true });
    expect(pick(['default', 'plan'], 'plan', true)).toEqual({ id: 'plan', asks: true });
    expect(pick(['default', 'plan'], 'plan')).toEqual({ id: 'default', asks: true });
    // 2. An unknown, non-permissive current mode is kept, and doesn't ask.
    expect(pick(['careful', 'yolo'], 'careful')).toEqual({ id: 'careful', asks: false });
    // 3. A permissive current mode and no asking mode: none.
    for (const current of ['yolo', 'accept_edits', 'auto', 'Autopilot', 'full_access'])
      expect(pick([current, 'careful'], current), current).toBeNull();
    expect(pick(['agent'], 'auto')).toBeNull();
    expect(quirkOf('grok').authMethod).toBe('cached_token');
    expect(quirkOf('constructor')).toEqual({});
  });
});
