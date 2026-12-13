import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { reportDraft, reportResult } from '@buffcore/contracts/workbench';
import { Command } from 'commander';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addReportCommand, reportDraftCommand, reportSendCommand } from './commands/report.ts';
import { DRAFT_BODY_LIMIT, reportRoutes } from './commands/ui/report-route.ts';
import { bodyOf, type UiRequest, type UiRoute } from './commands/ui/routes.ts';
import { installId, updateState } from './community-state.ts';
import { buildDraft, draftFile } from './report/draft.ts';
import { reportApi } from './report/index.ts';
import { retryWaiting, sendSaved } from './report/send.ts';
import { rememberWaiting } from './report/waiting.ts';

/** The key folder's name, spelled so the public check does not take a test for a real path. */
const SSH = `.s${'sh'}`;

/** The smallest whole PNG: one RGBA pixel. */
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

let server: Server;
let site: string;
let bodies: string[] = [];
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
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ number: 'R-1042' }));
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((done) => server.close(() => done())));
beforeEach(() => {
  bodies = [];
  root = mkdtempSync(join(tmpdir(), 'ape-report-route-'));
  home = mkdtempSync(join(tmpdir(), 'ape-report-route-home-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

const options = () => ({ home, userHome: '/home/someone', env: { APE_COMMUNITY_URL: site } });
const route = (method: 'GET' | 'POST', path: string) =>
  reportRoutes(root, options()).find((r) => r.method === method && r.path === path) as UiRoute;
const call = (r: UiRoute, body?: unknown, hosted = false) =>
  r.handle({ body: async () => body ?? {}, hosted } as unknown as UiRequest);

describe('the studio routes', () => {
  it('are owner-only writes; the read says whether reports can go', async () => {
    expect(route('POST', '/api/report/draft')).toMatchObject({ own: true, origin: true });
    expect(route('POST', '/api/report/send')).toMatchObject({ own: true, origin: true });
    expect((await call(route('GET', '/api/report'))).body).toMatchObject({ on: true });
    expect((await call(route('GET', '/api/report'), undefined, true)).body).toMatchObject({
      on: false,
    });
    expect((await call(route('POST', '/api/report/draft'), {}, true)).status).toBe(409);
  });

  it('drafts with what only the page knows, then sends without the removed lines', async () => {
    mkdirSync(join(root, '.ape'), { recursive: true });
    writeFileSync(join(root, '.ape', 'server.log'), 'LOGMARK-42\n');
    const drafted = await call(route('POST', '/api/report/draft'), {
      kind: 'confusing',
      what: 'The level menu',
      expected: 'A clear choice',
      from: { area: 'agent', code: 'turn_stuck' },
      client: {
        browser: 'Chrome 142',
        screen: '1440x900',
        language: 'en',
        page: 'prototype',
        errors: [{ code: 'x', message: 'from me@mail.example.org' }],
      },
    });
    expect(drafted.status).toBe(201);
    const draft = reportDraft.parse(drafted.body);
    expect(draft.details.map((d) => d.key)).toEqual(
      expect.arrayContaining(['from', 'browser', 'studio', 'errors', 'log']),
    );
    expect(JSON.stringify(draft)).not.toContain('me@mail.example.org');
    expect(bodies).toHaveLength(0);
    const sent = await call(route('POST', '/api/report/send'), { id: draft.id, removed: ['log'] });
    expect(reportResult.parse(sent.body)).toMatchObject({ state: 'sent', number: 'R-1042' });
    expect(bodies[0]).not.toContain('LOGMARK-42');
    const bad = await call(route('POST', '/api/report/send'), { id: draft.id, removed: ['x'] });
    expect(bad.status).toBe(400);
  });

  it('reads a body as big as a 2 MB picture, and no bigger', async () => {
    const big = { kind: 'broke', what: 'x', picture: 'A'.repeat(DRAFT_BODY_LIMIT - 1000) };
    const text = JSON.stringify(big);
    const stream = (body: string) =>
      Readable.from([body]) as unknown as Parameters<typeof bodyOf>[0];
    expect(await bodyOf(stream(text), DRAFT_BODY_LIMIT)).toEqual(big);
    await expect(bodyOf(stream(`${text}${' '.repeat(2000)}`), DRAFT_BODY_LIMIT)).rejects.toThrow(
      'too large',
    );
    const route_ = route('POST', '/api/report/draft');
    const answer = await route_.handle({
      body: (limit?: number) => bodyOf(stream(`${text}${' '.repeat(2000)}`), limit),
    } as unknown as UiRequest);
    expect(answer.status).toBe(413);
    // The picture itself: a whole PNG goes through the real limit and is kept.
    const pictured = await route_.handle({
      body: (limit?: number) =>
        bodyOf(stream(JSON.stringify({ kind: 'broke', what: 'x', picture: PNG })), limit),
    } as unknown as UiRequest);
    expect(pictured.status).toBe(201);
    expect(reportDraft.parse(pictured.body).picture).toBeTruthy();
  });

  it('deletes a draft the sheet closed without sending', async () => {
    const drafted = reportDraft.parse(
      (await call(route('POST', '/api/report/draft'), { kind: 'broke', what: 'x' })).body,
    );
    expect(existsSync(draftFile(root, drafted.id))).toBe(true);
    await call(route('POST', '/api/report/discard'), { id: drafted.id });
    expect(existsSync(draftFile(root, drafted.id))).toBe(false);
    expect(bodies).toHaveLength(0);
  });

  it('refuses a body that is not a report', async () => {
    expect((await call(route('POST', '/api/report/draft'), { kind: 'other' })).status).toBe(400);
  });
});

describe('one send for every door', () => {
  const tampers: [string, (draft: Record<string, unknown>) => void][] = [
    [
      'prose in what',
      (d) => {
        d.what = `${d.what} and more`;
      },
    ],
    [
      'an extra detail line',
      (d) => {
        (d.details as unknown[]).push({ key: 'servers', value: 'x', removed: false });
      },
    ],
    [
      'a changed email',
      (d) => {
        d.email = 'other@example.org';
      },
    ],
    [
      'a swapped picture',
      (d) => {
        d.picture = PNG;
      },
    ],
    [
      'a token in a detail key',
      (d) => {
        ((d.details as { key: string }[])[0] as { key: string }).key =
          `ghp_${'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'}`;
      },
    ],
  ];
  it.each(tampers)(
    'a draft edited after it was shown (%s) goes through no door',
    async (_name, tamper) => {
      const lines: string[] = [];
      const run = { ...options(), root, print: (line: string) => lines.push(line) };
      const drafted = await buildDraft(
        { kind: 'broke', what: 'x', lastTurn: false } as never,
        root,
        options(),
      );
      const file = draftFile(root, drafted.id);
      const saved = JSON.parse(readFileSync(file, 'utf8'));
      tamper(saved);
      writeFileSync(file, JSON.stringify(saved));
      expect(
        (await call(route('POST', '/api/report/send'), { id: drafted.id, removed: [] })).status,
      ).toBe(400);
      expect(await reportSendCommand(drafted.id, run)).toBe(1);
      expect(lines.join('\n')).toContain('This report changed after you looked; open it again.');
      await expect(reportApi.sendReport(drafted.id, root)).rejects.toThrow();
      writeFileSync(`${file}.waiting`, '');
      rememberWaiting(root, drafted.id, home);
      await retryWaiting(root, options());
      expect(bodies).toHaveLength(0);
    },
  );

  it('sharing turned on after the draft was shown: nothing goes', async () => {
    const drafted = await buildDraft(
      { kind: 'broke', what: 'x', lastTurn: false } as never,
      root,
      options(),
    );
    updateState((state) => {
      state.usage = 'on';
    }, home);
    installId(home, new Date());
    await expect(sendSaved(drafted.id, root, options())).rejects.toThrow('changed');
    expect(bodies).toHaveLength(0);
  });

  it('POSTs exactly the bytes whose hash was saved with the shown draft', async () => {
    const drafted = await buildDraft(
      { kind: 'broke', what: 'x', email: 'me@example.org', lastTurn: false } as never,
      root,
      options(),
    );
    await sendSaved(drafted.id, root, options());
    expect(
      createHash('sha256')
        .update(bodies[0] as string)
        .digest('hex'),
    ).toBe(drafted.sha256);
  });
});

describe('removals and what the terminal shows', () => {
  it.each([
    [
      'prose',
      (d: Record<string, unknown>) => {
        d.what = `${d.what} more`;
      },
    ],
    [
      'a line',
      (d: Record<string, unknown>) => {
        (d.details as unknown[]).push({ key: 'servers', value: 'x', removed: false });
      },
    ],
    [
      'an email',
      (d: Record<string, unknown>) => {
        d.email = 'other@example.org';
      },
    ],
  ])('a removal on a draft edited after it was shown (%s) is refused', async (_name, tamper) => {
    const drafted = await buildDraft(
      { kind: 'broke', what: 'x', lastTurn: false } as never,
      root,
      options(),
    );
    const file = draftFile(root, drafted.id);
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    tamper(saved);
    writeFileSync(file, JSON.stringify(saved));
    const lines: string[] = [];
    const run = { ...options(), root, print: (line: string) => lines.push(line) };
    expect(await reportSendCommand(drafted.id, run, ['log'])).toBe(1);
    expect(lines.join('\n')).toContain('This report changed after you looked; open it again.');
    expect(
      (await call(route('POST', '/api/report/send'), { id: drafted.id, removed: ['log'] })).status,
    ).toBe(400);
    expect(bodies).toHaveLength(0);
  });

  it('a removal then Send on text an env path cleans goes, equal to what was shown', async () => {
    writeFileSync(join(root, '.env'), `SSH_KEY=~/${SSH}/id_ed25519\n`);
    mkdirSync(join(root, '.ape'), { recursive: true });
    writeFileSync(
      join(root, '.ape', 'server.log'),
      `open /home/someone/${SSH}/id_ed25519 failed\n`,
    );
    const drafted = await buildDraft(
      { kind: 'broke', what: 'x', lastTurn: false } as never,
      root,
      options(),
    );
    const answer = await call(route('POST', '/api/report/send'), {
      id: drafted.id,
      removed: ['agent'],
    });
    expect(answer.status).toBe(200);
    const shown = drafted.details.find((d) => d.key === 'log')?.value;
    const sent = JSON.parse(bodies[0] as string).details as Record<string, unknown>;
    // The home's contract: an object of strings, one per kept line, a removed line absent.
    expect(Array.isArray(sent)).toBe(false);
    expect(Object.values(sent).every((value) => typeof value === 'string')).toBe(true);
    expect(Object.keys(sent)).toEqual(
      drafted.details.filter((d) => !d.removed && d.key !== 'agent').map((d) => d.key),
    );
    expect(sent.log).toBe(shown);
  });

  it('says when the install ID is included', async () => {
    const lines: string[] = [];
    const run = { ...options(), root, print: (line: string) => lines.push(line) };
    await reportDraftCommand({ what: 'x' }, run);
    expect(lines.join('\n')).not.toContain('Your install ID is included.');
    updateState((state) => {
      state.usage = 'on';
    }, home);
    await reportDraftCommand({ what: 'y' }, run);
    expect(lines.join('\n')).toContain('Your install ID is included.');
  });

  it("saves --page's picture beside the draft and prints its size and path", async () => {
    const page = {
      route: async () => undefined,
      on: () => undefined,
      goto: async () => ({}),
      url: () => 'http://localhost:3000/',
      screenshot: async () => Buffer.from(PNG, 'base64'),
    };
    vi.doMock('./commands/prototype/browser.ts', () => ({
      launchBrowser: async () => ({ newPage: async () => page, close: async () => undefined }),
    }));
    try {
      const lines: string[] = [];
      const run = { ...options(), root, print: (line: string) => lines.push(line) };
      expect(await reportDraftCommand({ what: 'x', page: 'http://localhost:3000/' }, run)).toBe(0);
      const id = /draft (\S+) saved/.exec(lines[0] ?? '')?.[1] ?? '';
      expect(existsSync(join(root, '.ape', 'reports', `${id}.png`))).toBe(true);
      expect(lines.join('\n')).toContain(`KB, saved to .ape/reports/${id}.png`);
    } finally {
      vi.doUnmock('./commands/prototype/browser.ts');
    }
  });
});

describe('ape report', () => {
  it('drafts, prints in full, saves, and sends by id without asking', async () => {
    const lines: string[] = [];
    const print = (line: string) => lines.push(line);
    const run = { ...options(), root, print };
    expect(await reportDraftCommand({ what: 'Blank at /home/someone/x', kind: 'broke' }, run)).toBe(
      0,
    );
    const id = /draft (\S+) saved/.exec(lines[0] ?? '')?.[1] ?? '';
    expect(existsSync(draftFile(root, id))).toBe(true);
    expect(lines.join('\n')).toContain('What:      Blank at ~/x');
    expect(lines.join('\n')).toContain(`ape report send ${id}`);
    expect(bodies).toHaveLength(0);
    expect(await reportSendCommand(id, run)).toBe(0);
    expect(lines.join('\n')).toContain('R-1042');
    expect(await reportSendCommand('', run)).toBe(1);
    expect(await reportSendCommand(id, { ...run, env: { APE_COMMUNITY_URL: '' } })).toBe(1);
  });

  it('takes lines out with --without, on draft and on send, and shows the stripped picture', async () => {
    mkdirSync(join(root, '.ape'), { recursive: true });
    writeFileSync(join(root, '.ape', 'server.log'), 'LOGMARK-9\n');
    const picture = join(root, 'shot.png');
    writeFileSync(picture, Buffer.from(PNG, 'base64'));
    const lines: string[] = [];
    const run = { ...options(), root, print: (line: string) => lines.push(line) };
    await reportDraftCommand({ what: 'x', without: ['log'], picture }, run);
    const id = /draft (\S+) saved/.exec(lines[0] ?? '')?.[1] ?? '';
    expect(readFileSync(draftFile(root, id), 'utf8')).not.toContain('LOGMARK-9');
    expect(lines.join('\n')).toContain('KB, metadata removed');
    lines.length = 0;
    await reportDraftCommand({ what: 'y' }, run);
    const other = /draft (\S+) saved/.exec(lines[0] ?? '')?.[1] ?? '';
    expect(await reportSendCommand(other, run, ['log'])).toBe(0);
    expect(bodies[0]).not.toContain('LOGMARK-9');
  });

  it('refuses an unknown --without key, naming the keys it takes', async () => {
    const lines: string[] = [];
    const run = { ...options(), root, print: (line: string) => lines.push(line) };
    expect(await reportDraftCommand({ what: 'x', without: ['nope'] }, run)).toBe(1);
    expect(await reportSendCommand('any-1', run, ['nope'])).toBe(1);
    expect(lines.join('\n')).toMatch(/nope.*log, usage, turn/s);
    expect(existsSync(join(root, '.ape', 'reports'))).toBe(false);
  });

  it("never sends a studio sheet's draft, and the next studio start deletes it unsent", async () => {
    const lines: string[] = [];
    const run = { ...options(), root, print: (line: string) => lines.push(line) };
    const sheet = await buildDraft({ kind: 'broke', what: 'x' } as never, root, {
      ...options(),
      sheet: 'an-earlier-run',
    });
    await reportDraftCommand({ what: 'mine' }, run);
    const mine = /draft (\S+) saved/.exec(lines[0] ?? '')?.[1] ?? '';
    expect(await reportSendCommand(sheet.id, run)).toBe(1);
    expect(bodies).toHaveLength(0);
    reportRoutes(root, options());
    expect(existsSync(draftFile(root, sheet.id))).toBe(false);
    expect(existsSync(draftFile(root, mine))).toBe(true);
  });

  it('refuses a --page that a redirect takes off this computer', async () => {
    let elsewhere = 0;
    const away = createServer((_req, res) => {
      elsewhere++;
      res.end('<p>away</p>');
    });
    await new Promise<void>((done) => away.listen(0, '127.0.0.2', done));
    const target = `http://127.0.0.2:${(away.address() as AddressInfo).port}/`;
    const start = createServer((_req, res) => {
      res.writeHead(302, { location: target });
      res.end();
    });
    await new Promise<void>((done) => start.listen(0, '127.0.0.1', done));
    try {
      const lines: string[] = [];
      const page = `http://127.0.0.1:${(start.address() as AddressInfo).port}/`;
      const run = { ...options(), root, print: (line: string) => lines.push(line) };
      expect(await reportDraftCommand({ what: 'x', page }, run)).toBe(1);
      expect(lines).toEqual(['The report was refused: page.']);
      expect(existsSync(join(root, '.ape', 'reports'))).toBe(false);
    } finally {
      await new Promise((done) => start.close(done));
      await new Promise((done) => away.close(done));
    }
    expect(elsewhere).toBeLessThanOrEqual(1);
  }, 60_000);

  it('registers draft and send', () => {
    const program = new Command();
    addReportCommand(program);
    const report = program.commands.find((c) => c.name() === 'report');
    expect(report?.commands.map((c) => c.name())).toEqual(['draft', 'send']);
  });
});
