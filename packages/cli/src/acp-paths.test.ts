import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  PermissionOption,
  RequestPermissionRequest,
  ToolCallContent,
  ToolCallUpdate,
} from '@agentclientprotocol/sdk';
import { afterAll, describe, expect, it } from 'vitest';
import { commandLine, studioCall } from './commands/ui/chat/acp/calls.ts';
import { checkPath } from './commands/ui/chat/acp/check.ts';
import { callValues, checkCall } from './commands/ui/chat/acp/hidden.ts';
import { answerPermission, type Decision } from './commands/ui/chat/acp/permission.ts';
import { createToolMemory } from './commands/ui/chat/acp/tools.ts';

// The long spelling: a short one (a temp folder under ALPHAO~1) is only the root's own prefix.
const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'acp-paths-')));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const OPTIONS: PermissionOption[] = [
  { optionId: 'once', name: 'Once', kind: 'allow_once' },
  { optionId: 'no', name: 'No', kind: 'reject_once' },
];

/** How the bridge decides one request (and its earlier updates), with no studio to ask. */
async function decide(
  toolCall: ToolCallUpdate,
  earlier: ToolCallUpdate[] = [],
  platform?: NodeJS.Platform,
): Promise<Decision> {
  const memory = createToolMemory();
  for (const update of earlier) memory.note(update);
  const decisions: Decision[] = [];
  const request: RequestPermissionRequest = { sessionId: 's', toolCall, options: OPTIONS };
  await answerPermission(request, {
    cwd: root,
    root,
    hidden: HIDDEN,
    ...(platform ? { platform } : {}),
    // No studio: any request that reaches it is refused by the studio, not the rule.
    channel: join(root, 'no-channel'),
    signal: new AbortController().signal,
    memory,
    quirk: {},
    decided: (decision) => decisions.push(decision),
    reason: () => undefined,
  });
  return decisions[0] as Decision;
}
const byRule = { outcome: 'refused', by: 'rule' };
const HIDDEN = ['.env', 'secrets/', 'config/prod.json'];
const B = String.fromCharCode(92);
/** Each input, as a request of one kind, is refused by the rule. */
async function allRefused(
  kind: ToolCallUpdate['kind'],
  inputs: Record<string, unknown>[],
  platform?: NodeJS.Platform,
) {
  for (const rawInput of inputs)
    expect(
      await decide({ toolCallId: 'k', kind, rawInput }, [], platform),
      JSON.stringify(rawInput),
    ).toMatchObject(byRule);
}

describe('every path a request names', () => {
  it('refuses a hidden path that only a diff names, in the request or an earlier update', async () => {
    const diff: ToolCallContent[] = [
      { type: 'diff', path: join(root, '.env'), oldText: null, newText: 'x' },
    ];
    expect(await decide({ toolCallId: 'd', kind: 'edit', content: diff })).toMatchObject(byRule);
    const early: ToolCallUpdate = { toolCallId: 'd', kind: 'edit', content: diff };
    expect(await decide({ toolCallId: 'd' }, [early])).toMatchObject(byRule);
  });

  it('refuses a hidden path in any field, list or key', async () => {
    const inputs: Record<string, unknown>[] = [
      { from: 'a.txt', to: '.env' },
      { oldPath: 'a.txt', newPath: '.env' },
      { src: 'a.txt', dest: '.env' },
      { target: 'secrets/key' },
      { uri: pathToFileURL(join(root, 'sub', '..', '.env')).href },
      { file: '.env' },
      { filename: '.env' },
      { edits: [{ file_path: '.env', old_string: 'a', new_string: 'b' }] },
      { changes: { '.env': { kind: 'add' } } },
      { deep: { a: { b: { c: '.env' } } } },
    ];
    for (const rawInput of inputs)
      expect(
        await decide({ toolCallId: 'm', kind: 'move', rawInput }),
        JSON.stringify(rawInput),
      ).toMatchObject(byRule);
    // A diff's other paths too.
    const moved = { type: 'diff', path: 'a.txt', oldPath: 'b.txt', newPath: '.env' };
    expect(
      await decide({
        toolCallId: 'n',
        kind: 'move',
        content: [moved as unknown as ToolCallContent],
      }),
    ).toMatchObject(byRule);
    // A field's other case, where the system folds case; on Linux `.ENV` is another file, by design.
    const upper = { toolCallId: 'u', kind: 'move', rawInput: { filename: '.ENV' } } as const;
    for (const platform of ['win32', 'darwin'] as const)
      expect(await decide(upper, [], platform), platform).toMatchObject(byRule);
    expect(await decide(upper, [], 'linux')).toMatchObject({ by: 'studio' });
  });

  it('asks the studio for paths that are not hidden, and refuses past the walk limits', async () => {
    const plain = await decide({ toolCallId: 'p', kind: 'move', rawInput: { to: 'b.txt' } });
    expect(plain).toMatchObject({ by: 'studio' });
    let deep: unknown = 'a.txt';
    for (let i = 0; i < 8; i += 1) deep = { deeper: deep };
    expect(await decide({ toolCallId: 'x', kind: 'edit', rawInput: deep })).toMatchObject(byRule);
    const many = { list: Array.from({ length: 600 }, (_, i) => `f${i}.txt`) };
    expect(await decide({ toolCallId: 'y', kind: 'edit', rawInput: many })).toMatchObject(byRule);
    expect(
      callValues([{ a: ['b', { path: 'd', text: 'e', kind: 'f', cmd: 'x "y z"', cwd: 'w' }] }]),
    ).toEqual({
      paths: ['a', 'b', 'd', 'w'],
      words: ['x', 'y', 'z'],
      escaped: [],
      folders: ['w'],
    });
    const words = { command: Array.from({ length: 260 }, () => 'a b').join(' ') };
    expect(await decide({ toolCallId: 'w', kind: 'execute', rawInput: words })).toMatchObject(
      byRule,
    );
  });

  it('refuses an 8.3 short name only on Windows, the one system with short names', async () => {
    const read = (path: string) => ({ toolCallId: 's', kind: 'read' as const, rawInput: { path } });
    const run = (command: string) => ({
      toolCallId: 'g',
      kind: 'execute' as const,
      rawInput: { command },
    });
    for (const path of ['ENV~1', 'SECRE~12/k.txt', `SECRET~1${B}k.txt`])
      expect(await decide(read(path), [], 'win32'), path).toMatchObject(byRule);
    // On Windows a `~<digits>` word is refused too; `HEAD^` names the same commit.
    expect(await decide(run('git diff HEAD~1'), [], 'win32')).toMatchObject(byRule);
    expect(await decide(run('git diff HEAD^'), [], 'win32')).toMatchObject({ by: 'studio' });
    const commands = ['git diff HEAD~1', 'git show HEAD~1:README.md', 'npm i pkg@~1.2'];
    for (const platform of ['linux', 'darwin'] as const) {
      expect(await decide(read('ENV~1'), [], platform), platform).toMatchObject({ by: 'studio' });
      for (const command of commands)
        expect(await decide(run(command), [], platform), `${platform} ${command}`).toMatchObject({
          by: 'studio',
        });
    }
    const prose = { toolCallId: 'u', kind: 'read' as const, rawInput: { note: 'about ~5 min' } };
    expect(await decide(prose, [], 'win32')).toMatchObject({ by: 'studio' });
  });

  it('refuses odd spellings outright, and hidden names outside the root', async () => {
    const env = join(root, '.env');
    const slashed = (path: string) => path.split(B).join('/');
    const short = `${basename(root).slice(0, 6).toUpperCase()}~1`;
    const inputs: Record<string, unknown>[] = [
      { target: `${B}${B}?${B}${env}` },
      { target: `${B}${B}?${B}${join(root, 'a.txt')}` },
      { target: `${B}${B}.${B}${join(root, 'a.txt')}` },
      { target: `//?/${slashed(join(root, 'a.txt'))}` },
      { target: `//./${slashed(join(root, 'a.txt'))}` },
      { target: `${B}${B}localhost${B}C$${B}x${B}a.txt` },
      { target: '//host/share/a.txt' },
      { target: 'file://host/share/a.txt' },
      { target: join(root, '..', short, 'a.txt') },
      { target: `${pathToFileURL(join(root, 'sub')).href}%5C..%5C.env` },
      { cwd: 'sub', file: '../.env' },
      { target: 'file:.env' },
      { vendor: { note: '/elsewhere/.env' } },
      { target: '%252Eenv' },
    ];
    for (const rawInput of inputs)
      expect(
        await decide({ toolCallId: 'o', kind: 'move', rawInput }),
        JSON.stringify(rawInput),
      ).toMatchObject(byRule);
    const diff = { type: 'diff', path: `${B}${B}?${B}${env}`, oldText: null, newText: 'x' };
    expect(
      await decide({
        toolCallId: 'q',
        kind: 'edit',
        content: [diff as unknown as ToolCallContent],
      }),
    ).toMatchObject(byRule);
  });

  it('never reads file contents as paths', async () => {
    const text = 'Copy .env.example to .env, then see secrets/README and //host/x';
    const diff = { type: 'diff', path: join(root, 'README.md'), oldText: 'a', newText: text };
    expect(
      await decide({
        toolCallId: 'r',
        kind: 'edit',
        content: [diff as unknown as ToolCallContent],
      }),
    ).toMatchObject({ by: 'studio' });
    const rawInput = {
      file_path: 'README.md',
      old_string: '.env',
      new_string: text,
      content: text,
    };
    expect(await decide({ toolCallId: 'r', kind: 'edit', rawInput })).toMatchObject({
      by: 'studio',
    });
    const block = { type: 'content', content: { type: 'text', text } };
    expect(
      await decide({ toolCallId: 'r', kind: 'edit', content: [block as ToolCallContent] }),
    ).toMatchObject({ by: 'studio' });
  });

  it('refuses a command run in a folder outside the turn', async () => {
    for (const cwd of ['..', join(root, '..'), '/'])
      expect(
        await decide({ toolCallId: 'c', kind: 'execute', rawInput: { command: 'ls', cwd } }),
        cwd,
      ).toMatchObject(byRule);
    const inside = {
      toolCallId: 'c',
      kind: 'execute' as const,
      rawInput: { command: 'ls', cwd: 'sub' },
    };
    expect(await decide(inside)).toMatchObject({ by: 'studio' });
  });

  it.runIf(process.platform === 'win32')('refuses a path on another drive', async () => {
    const other = /^[cC]:/.test(root) ? `D:${B}x${B}a.txt` : `C:${B}x${B}a.txt`;
    expect(checkPath(other, { base: root, root, hidden: [] })).toEqual({ result: 'outside' });
    await allRefused('read', [{ path: other }]);
  });
});

describe('the one path check', () => {
  const name = basename(root);
  const config = (path: string) => checkPath(path, { base: root, root, hidden: HIDDEN });

  it('collapses dots by text and folds each segment before it matches a run of segments', async () => {
    const hidden = [
      `${root}.${B}config${B}.${B}prod.json`,
      `config${B}x${B}..${B}prod.json`,
      `..${B}${name}.${B}config${B}prod.json`,
      `..${B}${name}. ${B}config${B}prod.json.`,
      `CONFIG/Prod.JSON::$DATA`,
      'config/prod.json:other',
      'sub/../.env',
      '.env. ',
    ];
    for (const path of hidden)
      expect(
        checkPath(path, { base: root, root, hidden: HIDDEN, platform: 'win32' }),
        path,
      ).toEqual({ result: 'hidden' });
    // In every walked field, a map's keys and a diff's path.
    await allRefused('move', [
      { file: `..${B}${name}.${B}config${B}.${B}prod.json` },
      { target: `config${B}x${B}..${B}prod.json` },
      { changes: { [`${root}.${B}config${B}prod.json`]: { kind: 'add' } } },
      { cwd: 'config', file: 'prod.json' },
    ]);
    const diff = { type: 'diff', path: `config/x/../prod.json`, oldText: null, newText: 'x' };
    expect(
      await decide({
        toolCallId: 'f',
        kind: 'edit',
        content: [diff as unknown as ToolCallContent],
      }),
    ).toMatchObject(byRule);
  });

  it('says outside for a path that collapses out of the root, and ok inside it', async () => {
    expect(config(`sub${B}..${B}..${B}a.txt`)).toEqual({ result: 'outside' });
    expect(config(join(dirname(root), `${name}-other`, 'a.txt'))).toEqual({ result: 'outside' });
    expect(config('/elsewhere/a.txt')).toEqual({ result: 'outside' });
    // Outside, but naming a hidden name: hidden, so a command's word still refuses.
    expect(config('/elsewhere/.env')).toEqual({ result: 'hidden' });
    expect(config('../.env')).toEqual({ result: 'hidden' });
    expect(config(`sub${B}..${B}a.txt`)).toMatchObject({ result: 'ok' });
    expect(config('config/dev.json')).toMatchObject({ result: 'ok' });
    await allRefused('read', [{ path: `sub/../../a.txt` }, { vendor: '../x' }]);
  });

  it('refuses odd spellings with a reason', () => {
    const cases: [string, string][] = [
      ['a\0.txt', 'nul'],
      ['a%00.txt', 'nul'],
      ['%2525252525', 'encoding'],
      ['%FF.txt', 'encoding'],
      [`${B}${B}?${B}${join(root, 'a.txt')}`, 'device'],
      [`//?/${join(root, 'a.txt')}`, 'device'],
      [`${B}${B}server${B}share`, 'device'],
      ['file://host/share/a.txt', 'device'],
      ['C:a.txt', 'drive'],
      ['PROGRA~1/a.txt', 'short'],
      [join(root, 'SECRE~1', 'k.txt'), 'short'],
      ['.../a.txt', 'segment'],
      [`a${B}. ${B}b`, 'segment'],
    ];
    // Short names only on Windows, so every case is read as there.
    for (const [path, reason] of cases)
      expect(
        checkPath(path, { base: root, root, hidden: HIDDEN, platform: 'win32' }),
        path,
      ).toEqual({ result: 'refused', reason });
  });

  it('reads the root in each of its spellings, and case only where names ignore it', () => {
    expect(checkPath(join(root, 'a.txt'), { base: root, root, hidden: [] })).toMatchObject({
      result: 'ok',
    });
    const upper = { base: root, root, hidden: HIDDEN };
    expect(checkPath('.ENV', { ...upper, platform: 'win32' })).toEqual({ result: 'hidden' });
    expect(checkPath('.ENV', { ...upper, platform: 'darwin' })).toEqual({ result: 'hidden' });
    expect(checkPath('.ENV', { ...upper, platform: 'linux' })).toMatchObject({ result: 'ok' });
    expect(checkPath('.env', { ...upper, platform: 'linux' })).toEqual({ result: 'hidden' });
  });

  it('reads every word of a command, a device-form search pattern, and a NUL', async () => {
    await allRefused('execute', [
      { command: ['cat', 'config/prod.json'] },
      { cmd: ['bash', '-lc', 'cat .env'] },
      { command: 'cat .env' },
      { cmd: 'type ".env"' },
      { command: 'cat --file=.env' },
      { command: 'cat $(echo x) <.env' },
      { command: 'ls', args: ['-la', 'secrets/key'] },
      { command: 'cmd', args: [`type config${B}x${B}..${B}prod.json`] },
    ]);
    await allRefused('search', [
      { pattern: `${B}${B}?${B}${root}${B}a` },
      { pattern: `//./${root}` },
      { path: 'a\0.txt' },
      { file: 'a%00b' },
    ]);
    const plain = { command: 'git status --short', description: 'see .env' };
    expect(await decide({ toolCallId: 'g', kind: 'execute', rawInput: plain })).toMatchObject({
      by: 'studio',
    });
  });

  it("lets a command's words lie outside the root, never hidden or oddly spelled", async () => {
    for (const rawInput of [
      { command: 'cmd /c dir' },
      { command: '/usr/bin/env node x.js' },
      { cmd: ['cat', '/etc/hosts'] },
      { command: 'cat', args: [join(dirname(root), 'other', 'a.txt')] },
    ])
      expect(
        await decide({ toolCallId: 'o', kind: 'execute', rawInput }),
        JSON.stringify(rawInput),
      ).toMatchObject({ by: 'studio' });
    await allRefused('execute', [
      { command: 'cat ../.env' },
      { command: `type ${B}${B}?${B}${join(root, '.env')}` },
      { command: `type ${B}${B}?${B}${join(root, 'a.txt')}` },
      // Every other field still refuses a path outside the root, and so does a command's folder.
      { command: 'cat x', path: '/etc/hosts' },
      { command: 'ls', cwd: '/etc' },
    ]);
    await allRefused('execute', [{ command: 'cat PROGRA~1/a.txt' }], 'win32');
  });
});

describe('decoding, short names, quoting and folding', () => {
  const check = (path: string, platform?: NodeJS.Platform, hidden = HIDDEN) =>
    checkPath(path, { base: root, root, hidden, ...(platform ? { platform } : {}) });
  const short = { result: 'refused', reason: 'short' };
  /** Each value refused as a path field, a location and a command's word. */
  async function refusedEverywhere(value: string, platform?: NodeJS.Platform) {
    await allRefused('read', [{ path: value }], platform);
    const located = { toolCallId: 'l', kind: 'read' as const, locations: [{ path: value }] };
    expect(await decide(located, [], platform), value).toMatchObject(byRule);
    await allRefused(
      'execute',
      [{ command: ['cmd', '/c', 'type', value] }, { cmd: `type ${value}` }],
      platform,
    );
  }

  it('refuses a value whose decoding makes a dot segment or a separator', async () => {
    for (const value of [
      'sub/.secrets/%2e%2e/../k.txt',
      `${root}/sub/.secrets/%2e%2e/../k.txt`,
      'x/config/%2e%2e/../prod.json',
      `x${B}config${B}%2E%2E${B}..${B}prod.json`,
      'sub/.secrets/%252e%252e/../k.txt',
      'x/%2e/config/prod.json',
      'a/.%2e/b',
      '%2e%2e%2f.env',
      'x%2f..%2f..%2fconfig%2fprod.json',
      '%2e%2e%5c.env',
      'x/%252e%252e%252f.env',
      `${pathToFileURL(join(root, 'x')).href}/%2e%2e/.env`,
    ]) {
      expect(check(value), value).toEqual({ result: 'refused', reason: 'encoding' });
      await refusedEverywhere(value);
    }
    // A link's own encoding of plain characters stays allowed.
    const spaced = pathToFileURL(join(root, 'a b.txt')).href;
    expect(spaced).toContain('%20');
    expect(check(spaced)).toMatchObject({ result: 'ok' });
    expect(check('a%20b.txt')).toMatchObject({ result: 'ok' });
    const read = { toolCallId: 'r', kind: 'read' as const, rawInput: { path: spaced } };
    expect(await decide(read)).toMatchObject({ by: 'studio' });
  });

  it('refuses an 8.3 segment anywhere, keeping only the root’s own spellings', async () => {
    const driveless = root.replace(/^[A-Za-z]:/, '');
    for (const value of [
      `${driveless}${B}SECRET~1${B}k.txt`,
      `${driveless}/A5AA4~1.SQL`,
      'A5AA4~1.SQL',
    ]) {
      expect(check(value, 'win32'), value).toEqual(short);
      await refusedEverywhere(value, 'win32');
    }
    // A root given long, named in a short spelling (`ALPHAO~1`), with and without its drive.
    const long = 'C:/Users/LongName/acp-no-such-root';
    const context = { cwd: long, root: long, hidden: HIDDEN, platform: 'win32' as const };
    const shortRoot = `C:${B}Users${B}LONGNA~1${B}acp-no-such-root`;
    for (const value of [
      `${shortRoot}${B}k.txt`,
      `${B}Users${B}LONGNA~1${B}acp-no-such-root${B}k.txt`,
      `C:${B}Users${B}LONGNA~1${B}other${B}a.txt`,
    ]) {
      expect(checkCall([{ path: value }], context), value).toEqual(short);
      expect(checkCall([{ command: ['cmd', '/c', 'type', value] }], context), value).toEqual(short);
    }
    // A root given in its short spelling keeps it; a short name after it is still refused.
    const given = { ...context, cwd: shortRoot, root: shortRoot };
    expect(checkCall([{ path: `${shortRoot}${B}a.txt` }], given)).toMatchObject({ result: 'ok' });
    const inside = `${B}Users${B}LONGNA~1${B}acp-no-such-root${B}SECRET~1${B}k.txt`;
    expect(checkCall([{ command: `type ${inside}` }], given)).toEqual(short);
    // Without a drive, read on the root's: inside it, so its own short spelling is kept.
    const noDrive = `${B}Users${B}LONGNA~1${B}acp-no-such-root${B}a.txt`;
    expect(checkCall([{ path: noDrive }], given)).toMatchObject({ result: 'ok' });
    expect(
      checkCall([{ path: `${B}Users${B}LongName${B}acp-no-such-root${B}a.txt` }], context),
    ).toMatchObject({ result: 'ok' });
  });

  it("reads each command token again without its quoting, and a call's folder from dir", async () => {
    await allRefused('execute', [
      { command: 'cat ".e"nv' },
      { command: "cat '.e'nv" },
      { command: 'cat .e""nv' },
      { command: 'Get-Content .e`nv' },
      { command: "cat $'\\x2eenv'" },
      { command: "cat $'\\056env'" },
      { command: 'cat .e\\nv' },
      { command: 'cat "secr"ets/key' },
      { cmd: ['bash', '-lc', 'cat --file=".e"nv'] },
      { command: `type "${root}${B}.e"nv` },
    ]);
    // A Windows path's backslashes, read as escapes, look drive-relative: still the studio's.
    for (const rawInput of [
      { command: `type "C:${B}Users${B}x${B}a.txt"` },
      { command: `type ${join(root, 'a.txt')}` },
      { command: 'echo "hello world"' },
    ])
      expect(
        await decide({ toolCallId: 'q', kind: 'execute', rawInput }),
        JSON.stringify(rawInput),
      ).toMatchObject({ by: 'studio' });
    await allRefused('move', [
      { directory: 'config', file: 'prod.json' },
      { dir: 'config', path: 'prod.json' },
    ]);
  });

  it('folds names as each system reads them', () => {
    const on = (platform: NodeJS.Platform, path: string, hidden = HIDDEN) =>
      check(path, platform, hidden).result;
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      expect(on(platform, 'cafe\u0301/k', ['caf\u00e9/']), platform).toBe('hidden');
      expect(on(platform, 'caf\u00e9/k', ['cafe\u0301/']), platform).toBe('hidden');
    }
    for (const [path, hidden] of [
      ['.\u017Fecrets/k', ['.secrets/']],
      ['.\uFF25\uFF2E\uFF36', HIDDEN],
      ['SECRETS/K', HIDDEN],
      ['\u212Aey.pem', ['key.pem']],
    ] as const) {
      expect(on('win32', path, [...hidden]), path).toBe('hidden');
      expect(on('darwin', path, [...hidden]), path).toBe('hidden');
      expect(on('linux', path, [...hidden]), path).toBe('ok');
    }
    const envs = ['.env', '.env.*', '!.env.example'];
    for (const [path, windows, mac, linux] of [
      ['.env.example:x', 'ok', 'hidden', 'hidden'],
      ['.env ', 'hidden', 'ok', 'ok'],
      ['.env.', 'hidden', 'hidden', 'hidden'],
      ['.env::$DATA', 'hidden', 'ok', 'ok'],
      ['...', 'refused', 'ok', 'ok'],
    ] as const) {
      expect(on('win32', path, envs), path).toBe(windows);
      expect(on('darwin', path, envs), path).toBe(mac);
      expect(on('linux', path, envs), path).toBe(linux);
    }
  });
});

describe('a command line', () => {
  it('is unknown when any part is not a string, and reads cmd', () => {
    expect(commandLine({ command: 'cat', args: ['.env', 1] }, false)).toBeNull();
    expect(commandLine({ command: ['cat', 2] }, false)).toBeNull();
    expect(commandLine({ command: 'cat', args: 'x' }, false)).toBeNull();
    expect(commandLine({ cmd: 'ls -la' }, false)).toBe('ls -la');
    expect(commandLine({ cmd: ['ls', 'a b'] }, false)).toBe("ls 'a b'");
    const call = {
      kind: 'execute' as const,
      locations: [],
      inputs: [],
      input: { command: 'cat', args: ['notes.txt', 1] },
      diffs: [],
      content: [],
      title: 'cat notes.txt',
    };
    expect(studioCall(call, root, {}, 'linux')).toEqual({
      tool: 'unknown',
      input: { kind: 'execute' },
    });
  });
});
