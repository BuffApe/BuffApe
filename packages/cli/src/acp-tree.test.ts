import { describe, expect, it } from 'vitest';
import { commandHash, type Listed, parsePs } from './commands/ui/chat/acp/listing.ts';
import { type ParentHost, parentCheck } from './commands/ui/chat/acp/parent.ts';
import { descendantsOf, provenLive, unprovenLive, watchTree } from './commands/ui/chat/acp/tree.ts';

const entry = (pid: number, ppid: number, started: string, line = `cmd-${pid}`): Listed => ({
  pid,
  ppid,
  started,
  name: 'node',
  line,
  command: commandHash(line),
});
const noteOf = ({ pid, started, command }: Listed) => ({ pid, started, command });

describe("the agent's process tree", () => {
  it('reads ps in the C locale and UTC', () => {
    const out = [
      '    1     0 Wed Dec  9 16:14:33 2026 /sbin/init splash',
      '  420     1 Thu Jan  1 00:00:05 1970 node /x/agent.js --flag',
      'garbage',
    ].join('\n');
    const [init, agent] = parsePs(out);
    expect(init).toMatchObject({ pid: 1, ppid: 0, name: 'init', line: '/sbin/init splash' });
    expect(init?.started).toBe(String(Date.UTC(2026, 11, 9, 16, 14, 33) / 1000));
    expect(agent).toMatchObject({ pid: 420, ppid: 1, started: '5', name: 'node' });
    expect(agent?.command).toBe(commandHash('node /x/agent.js --flag'));
    expect(parsePs(out)).toHaveLength(2);
  });

  it('proves a note only by pid, start time and command line together', () => {
    const live = entry(10, 1, '100');
    const list = [live];
    expect(provenLive(list, [noteOf(live)])).toEqual([live]);
    expect(provenLive(list, [{ ...noteOf(live), started: '99' }])).toEqual([]);
    expect(provenLive(list, [{ ...noteOf(live), command: commandHash('other') }])).toEqual([]);
    expect(provenLive(list, [{ ...noteOf(live), command: '' }])).toEqual([]);
    expect(unprovenLive(list, [{ pid: 10 }, { ...noteOf(live), command: 'x' }])).toEqual([live]);
    expect(unprovenLive(list, [noteOf(live)])).toEqual([]);
  });

  it('walks only from proven, live processes, to children started no earlier', () => {
    const agent = entry(10, 1, '100');
    const child = entry(11, 10, '101');
    const grandchild = entry(12, 11, '102');
    // A child of a pid the agent reused would be older than it.
    const older = entry(13, 10, '50');
    // A dead parent's child: its parent (20) is not in the list.
    const orphan = entry(21, 20, '103');
    const list = [agent, child, grandchild, older, orphan];
    const pids = (found: Listed[]) => found.map((item) => item.pid).sort();
    expect(pids(descendantsOf(list, provenLive(list, [noteOf(agent)])))).toEqual([10, 11, 12]);
    // A dead noted parent proves nothing: its child is left.
    expect(
      descendantsOf(list, provenLive(list, [{ pid: 20, started: '90', command: 'x' }])),
    ).toEqual([]);
  });
});

describe("the agent's tree at a stop, on POSIX (a fake host)", () => {
  /** A host whose list is `processes` now; it records each list and each kill. */
  function fakeHost(processes: Listed[]) {
    const calls: string[] = [];
    const killed: number[] = [];
    return {
      processes,
      calls,
      killed,
      host: {
        list: async () => {
          calls.push('list');
          return [...processes];
        },
        kill: (doomed: readonly Listed[]) => {
          calls.push('kill');
          killed.push(...doomed.map((item) => item.pid));
        },
      },
    };
  }

  it('lists before the group kill, so a child that left the group is still killed', async () => {
    const agent = entry(10, process.pid, '100');
    const left = entry(11, 10, '101');
    const fake = fakeHost([agent]);
    const watch = watchTree(10, 60_000, 'linux', fake.host);
    await new Promise((done) => setTimeout(done, 20));
    // The child starts after the last poll, then calls setsid.
    fake.processes.push(left);
    await watch.kill(() => {
      fake.calls.push('group');
      // The group kill ends the agent; its child, out of the group, is now init's.
      fake.processes.splice(0, fake.processes.length, { ...left, ppid: 1 });
    });
    expect(fake.calls).toEqual(['list', 'list', 'group', 'list', 'kill']);
    expect(fake.killed).toEqual([11]);
  });

  it('lists on POSIX even when nothing beyond the agent was noted; on Windows /T suffices', async () => {
    for (const [platform, calls] of [
      ['linux', ['list', 'list', 'group', 'list', 'kill']],
      ['win32', ['list', 'group']],
    ] as const) {
      const fake = fakeHost([entry(10, process.pid, '100')]);
      const watch = watchTree(10, 60_000, platform, fake.host);
      await new Promise((done) => setTimeout(done, 20));
      await watch.kill(() => fake.calls.push('group'));
      expect(fake.calls, platform).toEqual(calls);
    }
  });

  it('resolves false when the last list fails, so the leftover file is kept', async () => {
    for (const platform of ['linux', 'win32'] as const) {
      const agent = entry(10, process.pid, '100');
      const fake = fakeHost([agent, entry(11, 10, '101')]);
      // The polls (with a signal) work; every list at the stop fails.
      const host = {
        list: async (_: NodeJS.Platform, signal?: AbortSignal) =>
          signal ? fake.host.list() : null,
        kill: fake.host.kill,
      };
      const watch = watchTree(10, 60_000, platform, host);
      await new Promise((done) => setTimeout(done, 20));
      expect(await watch.kill(() => undefined), platform).toBe(false);
      expect(fake.killed, platform).toEqual([]);
      const working = fakeHost([agent, entry(11, 10, '101')]);
      const kept = watchTree(10, 60_000, platform, working.host);
      await new Promise((done) => setTimeout(done, 20));
      expect(await kept.kill(() => undefined), platform).toBe(true);
      expect(working.killed, platform).toEqual([10, 11]);
    }
  });

  it('never kills what the second list no longer proves', async () => {
    const agent = entry(10, process.pid, '100');
    const fake = fakeHost([agent, entry(11, 10, '101')]);
    const watch = watchTree(10, 60_000, 'linux', fake.host);
    await new Promise((done) => setTimeout(done, 20));
    // Pid 11 is reused by another command between the lists.
    await watch.kill(() => fake.processes.splice(0, 2, entry(11, 1, '105', 'other')));
    expect(fake.killed).toEqual([]);
  });
});

describe("the bridge's parent", () => {
  const host = (over: Partial<ParentHost>): ParentHost => ({
    ppid: () => 7,
    alive: () => true,
    facts: async (pid) => ({ pid, started: '100' }),
    state: async () => 'alive',
    ...over,
  });

  it('is gone when its pid now holds another process, by start time', async () => {
    let reused = false;
    const check = parentCheck(
      7,
      host({ state: async (record) => (reused && record.started === '100' ? 'gone' : 'alive') }),
    );
    for (let i = 0; i < 10; i += 1) expect(await check()).toBe(false);
    reused = true;
    let gone = false;
    for (let i = 0; i < 10 && !gone; i += 1) gone = await check();
    expect(gone).toBe(true);
  });

  it('is gone when the pid is free or the parent pid changed', async () => {
    expect(await parentCheck(7, host({ alive: () => false }))()).toBe(true);
    expect(await parentCheck(7, host({ ppid: () => 1 }))()).toBe(true);
    expect(await parentCheck(7, host({ facts: async () => null }))()).toBe(true);
    expect(await parentCheck(7, host({}))()).toBe(false);
  });
});
