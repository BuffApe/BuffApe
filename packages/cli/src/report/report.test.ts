import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SECRET_RULES } from '../commands/check-secrets.ts';
import { readState, updateState } from '../community-state.ts';
import { resetId, setUsage } from '../usage-actions.ts';
import { readLog } from '../usage-log.ts';
import { buildDraft, discardDraft, draftFile, type ReportOptions, readDraft } from './draft.ts';
import { reportApi } from './index.ts';
import { removeDetails, retryWaiting, sendSaved } from './send.ts';

// Made-up homes only: never a real person's folder.
const SYNTHETIC_HOMES = ['/home/someone', 'C:\\Users\\someone', '/Users/someone'] as const;

let server: Server;
let site: string;
let bodies: string[] = [];
let answer = 201;
let reply: string | null = null;
let root: string;
let home: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      bodies.push(raw);
      res.writeHead(answer, { 'content-type': 'application/json' });
      res.end(reply ?? JSON.stringify({ number: `R-${1000 + bodies.length}` }));
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((done) => server.close(() => done())));

beforeEach(() => {
  bodies = [];
  answer = 201;
  reply = null;
  root = mkdtempSync(join(tmpdir(), 'ape-report-'));
  home = mkdtempSync(join(tmpdir(), 'ape-report-home-'));
  writeFileSync(join(root, 'package.json'), '{"dependencies":{"@buffcore/cli":"0.8.0"}}');
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

const options = (userHome: string = SYNTHETIC_HOMES[0]): ReportOptions => ({
  home,
  userHome,
  env: { APE_COMMUNITY_URL: site },
});
const draftOf = (extra: Record<string, unknown> = {}) =>
  buildDraft({ kind: 'broke', what: 'x', lastTurn: false, ...extra } as never, root, options());

/** A small seeded generator, so a failing case can be run again. */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
    return state / 2 ** 31;
  };
}
const ALNUM = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const word = (next: () => number, size: number, chars = ALNUM) =>
  Array.from({ length: size }, () => chars[Math.floor(next() * chars.length)]).join('');

/** One planted secret: the text placed, and the part that must never be seen again. */
type Plant = { text: string; never: string };

/**
 * A sample for each of the secret check's rules, its tail random: a rule without a sample fails
 * the test, so a new rule is covered the day it is added.
 */
const RULE_SAMPLES: Record<string, (tail: string) => Plant> = {
  'private key block': (tail) => ({
    text: `-----BEGIN RSA PRIVATE ${'KEY'}-----\n${tail}\n-----END RSA PRIVATE ${'KEY'}-----`,
    never: tail,
  }),
  'Anthropic API key': (tail) => ({ text: `sk-ant-${tail}`, never: tail }),
  'GitHub token': (tail) => ({ text: `ghp_${tail}`, never: tail }),
  'AWS access key': (tail) => ({
    text: `AKIA${tail.slice(0, 16).toUpperCase()}`,
    never: tail.slice(0, 16).toUpperCase(),
  }),
  'Slack token': (tail) => ({ text: `xoxb-${tail}`, never: tail }),
  'OpenAI API key': (tail) => ({ text: `sk-proj-${tail}`, never: tail }),
  'Google API key': (tail) => ({ text: `AIza${tail.slice(0, 35)}`, never: tail.slice(0, 35) }),
  'Stripe live key': (tail) => ({ text: `sk_live_${tail}`, never: tail }),
  'npm auth token': (tail) => ({
    text: `//registry.npmjs.org/:_authToke${'n'}=npm_${tail}`,
    never: tail,
  }),
  'password in a URL': (tail) => ({
    text: `https://admin:pw${tail}@db.example.org/x`,
    never: tail,
  }),
};

const LOWER = 'abcdefghijkmnpqrstuvwxyz';
/** Secrets by kind: each is a function of the seed's generator. */
const KINDS: Record<string, (next: () => number) => string> = {
  npm: (n) => `npm_${word(n, 36)}`,
  github: (n) => `ghp_${word(n, 36)}`,
  githubFine: (n) => `github_pat_${word(n, 30)}`,
  gitlab: (n) => `glpat-${word(n, 20)}`,
  slack: (n) => `xoxb-${word(n, 12)}`,
  stripe: (n) => `sk_live_${word(n, 12)}`,
  aws: (n) => `AKIA${word(n, 16, 'ABCDEFGHJKLMNPQRSTUVWXYZ234567')}`,
  jwt: (n) => `eyJ${word(n, 10)}.eyJ${word(n, 12)}.${word(n, 10)}`,
  long: (n) => `${word(n, 39)}9`,
};
/** A password only its key gives away: no shape at all. */
const plainPassword = (next: () => number) => `Pw-${word(next, 14, LOWER)}`;
const KEYS = ['token', 'api_key', 'password', 'client_secret', 'sessionId', 'auth', 'cookie'];
/** Every syntax a secret is written in, beside its key. */
const SYNTAXES: ((key: string, value: string) => string)[] = [
  (k, v) => `${k}=${v}`,
  (k, v) => `${k}: ${v}`,
  (k, v) => `{"${k}": "${v}"}`,
  (k, v) => `{'${k}': '${v}'}`,
  (k, v) => `export ${k.toUpperCase()}=${v} # the real one`,
  (_k, v) => `//registry.example.org/:_authToke${'n'}=${v}`,
  (_k, v) => `npmAuthToken: ${v}`,
  (_k, v) => `Authorization: Bearer ${v}`,
  (k, v) => `ape run --${k} ${v}`,
  (_k, v) => `https://user:${v}@db.example.org/x`,
];
/** And alone, where only its shape gives it away. */
const BARE: ((value: string) => string)[] = [
  (v) => `saw ${v} here`,
  (v) => `'${v}'`,
  (v) => `"${v}"`,
];

function generated(next: () => number): Plant[] {
  const kinds = Object.values(KINDS);
  const pick = <T>(list: T[]) => list[Math.floor(next() * list.length)] as T;
  return [
    ...SYNTAXES.flatMap((syntax) => {
      const value = next() < 0.5 ? plainPassword(next) : pick(kinds)(next);
      return [{ text: syntax(pick(KEYS), value), never: value }];
    }),
    ...BARE.map((bare) => {
      const value = pick(kinds)(next);
      return { text: bare(value), never: value };
    }),
  ];
}

function plants(next: () => number, userHome: string): Plant[] {
  const envValue = `env${word(next, 18)}`;
  const nested = `nested${word(next, 14)}`;
  writeFileSync(join(root, '.env'), `DATABASE_PASSWORD=${envValue} # the real one\nPORT=3000\n`);
  mkdirSync(join(root, 'apps', 'web'), { recursive: true });
  writeFileSync(join(root, 'apps', 'web', '.env.local'), `TOKEN="${nested}" # note\n`);
  const query = `q${word(next, 12)}`;
  const separator = userHome.includes('\\') ? '\\' : '/';
  const rules = SECRET_RULES.map(({ name }) => {
    const sample = RULE_SAMPLES[name];
    if (!sample) throw new Error(`No sample for the secret rule "${name}"`);
    return sample(word(next, 40));
  });
  return [
    ...rules,
    ...generated(next),
    { text: `the value ${envValue} again`, never: envValue },
    { text: `nested ${nested}`, never: nested },
    { text: `mail ${word(next, 6)}.person@mail.example.org`, never: '@mail.example.org' },
    { text: `${userHome}${separator}private-${word(next, 6)}`, never: 'someone' },
    { text: `encoded C%3A%5CUsers%5Csomeone%5C${word(next, 4)}`, never: 'someone' },
    { text: `see https://site.example.org/a?token=${query}#${query}`, never: query },
    { text: `GET /api/auth/callback?code=${query}x`, never: `${query}x` },
    { text: `postgres://admin:pw${query}@localhost:5432/db`, never: `pw${query}` },
  ];
}

const PLACES = ['what', 'expected', 'message', 'stack', 'browser', 'log'] as const;
type Place = (typeof PLACES)[number];

describe('a report never carries a planted secret (property)', () => {
  it.each(Array.from({ length: 24 }, (_, seed) => seed + 1))('seed %i', async (seed) => {
    const next = random(seed);
    const userHome = SYNTHETIC_HOMES[seed % SYNTHETIC_HOMES.length] as string;
    const planted = plants(next, userHome);
    const at = Object.fromEntries(PLACES.map((place) => [place, [] as string[]])) as Record<
      Place,
      string[]
    >;
    for (const plant of planted)
      at[PLACES[Math.floor(next() * PLACES.length)] as Place].push(plant.text);
    // The prompt of the last turn is never read unless the person ticks it.
    const prompt = `prompt-${word(next, 16)}`;
    mkdirSync(join(root, '.ape', 'chats', 'c1'), { recursive: true });
    writeFileSync(
      join(root, '.ape', 'chats', 'c1', 'chat.json'),
      JSON.stringify({
        messages: [
          { from: 'you', text: prompt },
          { from: 'agent', text: 'ok' },
        ],
      }),
    );
    // A key block whose END never came, longer than the log's cut: only cleaning before cutting hides it.
    const keyBody = Array.from({ length: 70 }, () => word(next, 64, LOWER));
    writeFileSync(
      join(root, '.ape', 'server.log'),
      `start\n${at.log.join('\n')}\n-----BEGIN PRIVATE ${'KEY'}-----\n${keyBody.join('\n')}\n`,
    );
    const draft = await buildDraft(
      {
        kind: 'broke',
        what: `It broke ${at.what.join(' ')}`,
        expected: `It works ${at.expected.join(' ')}`,
        lastTurn: false,
        removed: [],
        client: {
          browser: `Chrome 142 ${at.browser.join(' ')}`,
          screen: '1440x900',
          language: 'en',
          page: 'prototype',
          errors: [
            {
              code: 'preview_timeout',
              message: `failed ${at.message.join(' ')}`,
              stack: `Error\n    at ${root}/node_modules/@buffcore/cli/x.js:1:1 ${at.stack.join(' ')}`,
            },
          ],
        },
      },
      root,
      options(userHome),
    );
    expect(bodies).toHaveLength(0);
    const saved = readFileSync(draftFile(root, draft.id), 'utf8');
    const result = await sendSaved(draft.id, root, options(userHome));
    expect(result.state).toBe('sent');
    expect(bodies).toHaveLength(1);
    for (const text of [JSON.stringify(draft), saved, bodies[0] as string]) {
      for (const { never } of planted) expect(text).not.toContain(never);
      for (const line of keyBody) expect(text).not.toContain(line);
      expect(text).not.toContain(prompt);
      expect(text).not.toContain(root);
      expect(text.toLowerCase()).not.toContain('someone');
    }
  });
});

describe('removed lines', () => {
  it('a line removed in the draft is never on disk or on the wire, and the older draft is gone', async () => {
    mkdirSync(join(root, '.ape'), { recursive: true });
    writeFileSync(join(root, '.ape', 'server.log'), 'LOGMARK-7731 line\n');
    const first = await draftOf();
    expect(first.details.find((d) => d.key === 'log')?.value).toContain('LOGMARK-7731');
    const second = await draftOf({ removed: ['log'], replaces: first.id });
    expect(existsSync(draftFile(root, first.id))).toBe(false);
    const files = readdirSync(join(root, '.ape', 'reports'));
    expect(files).toEqual([`${second.id}.json`]);
    for (const file of files)
      expect(readFileSync(join(root, '.ape', 'reports', file), 'utf8')).not.toContain('LOGMARK');
    await sendSaved(second.id, root, options());
    expect(bodies[0]).not.toContain('LOGMARK-7731');
    expect(bodies).toHaveLength(1);
  });

  it('removeDetails blanks and keeps a line removed; refuses unknown keys, ids and paths', async () => {
    mkdirSync(join(root, '.ape'), { recursive: true });
    writeFileSync(join(root, '.ape', 'server.log'), 'LOGMARK-1\n');
    const draft = await draftOf();
    removeDetails(draft.id, ['log'], root);
    removeDetails(draft.id, [], root);
    expect(readFileSync(draftFile(root, draft.id), 'utf8')).not.toContain('LOGMARK-1');
    expect(() => removeDetails(draft.id, ['nope'], root)).toThrow('detail');
    await expect(sendSaved('missing-1', root, options())).rejects.toThrow('missing');
    await expect(sendSaved('../x', root, options())).rejects.toThrow('id');
    discardDraft(root, draft.id);
    expect(existsSync(draftFile(root, draft.id))).toBe(false);
    expect(bodies).toHaveLength(0);
  });
});

describe('the install ID and the usage events', () => {
  it('go only while sharing is on at the moment of sending', async () => {
    const off = await draftOf();
    expect(off.install).toBeUndefined();
    await sendSaved(off.id, root, options());
    expect(JSON.parse(bodies[0] as string).install).toBeUndefined();
    expect(readLog(home)).toHaveLength(0);
    updateState((state) => {
      state.usage = 'on';
    }, home);
    const on = await draftOf();
    expect(on.install?.id).toBeTruthy();
    await sendSaved(on.id, root, options());
    expect(JSON.parse(bodies[1] as string).install.id).toBe(on.install?.id);
    expect(readLog(home).map((e) => [e.name, (e.props as Record<string, unknown>).action])).toEqual(
      [['community_action', 'report']],
    );
  });

  it.each([
    ['turned off', (): void => void setUsage('off', home)],
    ['reset', (): void => void resetId({ home })],
    ['an off switch', (): void => undefined],
  ] as const)('a draft made while on sends neither after %s', async (name, change) => {
    updateState((state) => {
      state.usage = 'on';
    }, home);
    const draft = await draftOf();
    expect(draft.details.some((d) => d.key === 'usage')).toBe(true);
    change();
    const env =
      name === 'an off switch' ? { APE_COMMUNITY_URL: site, DO_NOT_TRACK: '1' } : undefined;
    // The body shown held the install ID: with sharing off now it would differ, so nothing goes.
    await expect(sendSaved(draft.id, root, { ...options(), ...(env && { env }) })).rejects.toThrow(
      'changed',
    );
    expect(bodies).toHaveLength(0);
    if (name === 'reset') expect(readState(home).install?.id).not.toBe(draft.install?.id);
  });
});

describe('honest sending', () => {
  it('offline or a home failure keeps the draft, and it goes once on the next start', async () => {
    answer = 500;
    const draft = await draftOf();
    expect(await sendSaved(draft.id, root, options())).toEqual({
      state: 'waiting',
      file: draft.file,
      why: 'failed',
    });
    expect(
      await sendSaved(draft.id, root, {
        ...options(),
        env: { APE_COMMUNITY_URL: 'http://127.0.0.1:9' },
      }),
    ).toMatchObject({ why: 'offline' });
    answer = 201;
    await retryWaiting(root, options());
    expect(bodies).toHaveLength(2);
    expect(existsSync(draftFile(root, draft.id))).toBe(false);
    await retryWaiting(root, options());
    expect(bodies).toHaveLength(2);
  });

  it('a refusal by the home is kept, said, and never retried', async () => {
    answer = 422;
    const draft = await draftOf();
    expect(await sendSaved(draft.id, root, options())).toMatchObject({ why: 'refused' });
    expect(existsSync(draftFile(root, draft.id))).toBe(true);
    answer = 201;
    await retryWaiting(root, options());
    expect(bodies).toHaveLength(1);
  });

  it('a 201 with an unreadable answer counts as sent, with no number, and is never sent again', async () => {
    reply = 'not json';
    const draft = await draftOf();
    expect(await sendSaved(draft.id, root, options())).toMatchObject({ state: 'sent', number: '' });
    expect(existsSync(draftFile(root, draft.id))).toBe(false);
    await retryWaiting(root, options());
    expect(bodies).toHaveLength(1);
  });

  it('with the home turned off, keeps the draft and sends nothing', async () => {
    const draft = await draftOf();
    const result = await sendSaved(draft.id, root, {
      ...options(),
      env: { APE_COMMUNITY_URL: '' },
    });
    expect(result).toMatchObject({ state: 'waiting', why: 'off' });
    expect(bodies).toHaveLength(0);
  });
});

describe('sheet drafts and waiting reports', () => {
  it('cleans the saved draft again at send: one an agent wrote a token into goes nowhere', async () => {
    const draft = await draftOf({ what: 'Blank preview' });
    const file = draftFile(root, draft.id);
    const token = `ghp_${'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'}`;
    writeFileSync(file, readFileSync(file, 'utf8').replace('Blank preview', `Blank ${token}`));
    await expect(sendSaved(draft.id, root, options())).rejects.toThrow('changed');
    writeFileSync(`${file}.waiting`, '');
    await retryWaiting(root, options());
    expect(bodies).toHaveLength(0);
  });
  it("a sheet's draft goes only from the studio run that drafted it", async () => {
    const draft = await buildDraft({ kind: 'broke', what: 'x', lastTurn: false } as never, root, {
      ...options(),
      sheet: 'run-1',
    });
    await expect(sendSaved(draft.id, root, options())).rejects.toThrow('sheet');
    await expect(sendSaved(draft.id, root, { ...options(), sheet: 'run-2' })).rejects.toThrow(
      'sheet',
    );
    expect(bodies).toHaveLength(0);
    expect((await sendSaved(draft.id, root, { ...options(), sheet: 'run-1' })).state).toBe('sent');
  });

  it('retries only what this ape recorded, never a pair planted in the product', async () => {
    const planted = await draftOf();
    writeFileSync(`${draftFile(root, planted.id)}.waiting`, '');
    await retryWaiting(root, options());
    expect(bodies).toHaveLength(0);
    answer = 503;
    const kept = await draftOf();
    await sendSaved(kept.id, root, options());
    answer = 201;
    await retryWaiting(root, options());
    expect(bodies).toHaveLength(2);
    expect(existsSync(draftFile(root, planted.id))).toBe(true);
    expect(existsSync(draftFile(root, kept.id))).toBe(false);
  });

  it('the public GitHub link carries no last turn, log or usage line', async () => {
    mkdirSync(join(root, '.ape', 'chats', 'c1'), { recursive: true });
    writeFileSync(
      join(root, '.ape', 'chats', 'c1', 'chat.json'),
      JSON.stringify({ messages: [{ from: 'you', text: 'TURNMARK' }] }),
    );
    writeFileSync(join(root, '.ape', 'server.log'), 'LOGMARK\n');
    const sent = await sendSaved((await draftOf({ lastTurn: true })).id, root, options());
    const url = sent.state === 'sent' ? decodeURIComponent(sent.githubUrl ?? '') : '';
    expect(url).not.toContain('TURNMARK');
    expect(url).not.toContain('LOGMARK');
    expect(bodies[0]).toContain('TURNMARK');
  });
});

describe('the draft', () => {
  it('adds the last turn only when ticked, in full', async () => {
    mkdirSync(join(root, '.ape', 'chats', 'c1'), { recursive: true });
    writeFileSync(
      join(root, '.ape', 'chats', 'c1', 'chat.json'),
      JSON.stringify({
        messages: [
          { from: 'you', text: 'make it blue' },
          { from: 'agent', text: 'done' },
        ],
      }),
    );
    const ticked = await draftOf({ lastTurn: true });
    expect(ticked.details.find((d) => d.key === 'turn')?.value).toBe(
      'asked: make it blue\n\nanswered: done',
    );
  });

  it('follows no link: a linked log reads none, a linked reports folder is refused', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'ape-report-outside-'));
    try {
      writeFileSync(join(outside, 'server.log'), 'OUTSIDE-LOG\n');
      symlinkSync(outside, join(root, '.ape'), 'junction');
      const draft = buildDraft(
        { kind: 'broke', what: 'x', lastTurn: false } as never,
        root,
        options(),
      );
      await expect(draft).rejects.toThrow('linked');
      rmSync(join(root, '.ape'), { recursive: true, force: true });
      mkdirSync(join(root, '.ape'));
      symlinkSync(outside, join(root, '.ape', 'reports'), 'junction');
      await expect(draftOf()).rejects.toThrow('linked');
      expect(() => readDraft(root, 'x')).toThrow('linked');
      expect(() => discardDraft(root, 'x')).toThrow('linked');
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('refuses an idea on the wire and a picture that is not a whole PNG; the GitHub link is plain', async () => {
    const idea = await draftOf({ kind: 'idea' });
    await expect(sendSaved(idea.id, root, options())).rejects.toThrow('idea');
    await expect(draftOf({ picture: 'aGVsbG8=' })).rejects.toThrow('picture');
    const sent = await sendSaved((await draftOf({ what: 'Blank preview' })).id, root, options());
    expect(sent.state === 'sent' && sent.githubUrl).toMatch(/\/issues\/new\?title=Blank\+preview/);
  });

  it('exposes the two doors as types.ts names them', () => {
    expect(Object.keys(reportApi).sort()).toEqual(['draftReport', 'sendReport']);
  });
});
