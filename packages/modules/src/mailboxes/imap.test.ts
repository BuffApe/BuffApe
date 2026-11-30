import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMMAND_MS, ImapCertificateRefused, imapError, POLL_MS } from './imap-client.ts';
import { ImapSession, openImap } from './imap-session.ts';
import { watchMailbox } from './reader-watch.ts';
import { startMailboxReader } from './supervisor.ts';
import { LOGIN, PASSWORD, resolver } from './test/fixture.ts';
import { FakeImap, factory, imapSide } from './test/imap.ts';
import { folderReply, pipe } from './test/wire.ts';

const login = { user: LOGIN, pass: PASSWORD };

describe('guarded IMAP sessions', () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    [
      'aggregate response bytes',
      `* 1 FETCH (${`BODY[] {8192}\r\n${'x'.repeat(8192)} `.repeat(8)}BODY[] {8192}\r\n`,
      'ResponseTooLarge',
    ],
    ['response tokens', `* 1 FETCH (FLAGS (${'{1}\r\nx '.repeat(4100)}))\r\n`, 'TooManyTokens'],
  ])(
    'row 43: caps %s independently of the line and literal ceilings',
    async (_name, flood, code) => {
      vi.useFakeTimers();
      const { build, socket } = pipe('* OK hello\r\n', folderReply);
      const errors: unknown[] = [];
      const pending = openImap(
        {
          resolver: resolver(),
          createImap(options) {
            const client = build(options);
            client.on('error', (error: { code?: string }) => errors.push(error.code));
            return client;
          },
        },
        imapSide,
        login,
      );
      await vi.advanceTimersByTimeAsync(10);
      const { session } = await pending;
      try {
        socket.push(flood);
        await vi.advanceTimersByTimeAsync(COMMAND_MS + 100);
        expect(errors).toContain(code);
        expect(socket.destroyed).toBe(true);
      } finally {
        session.close();
        await vi.advanceTimersByTimeAsync(10);
      }
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it.each([
    ['a line without a terminator', Buffer.alloc(2 * 1024 * 1024, 'x'), 'unavailable'],
    ['no banner', undefined, 'timeout'],
  ])(
    'row 43: closes the actual transport on %s and clears every timer',
    async (_name, greeting, reason) => {
      vi.useFakeTimers();
      const { socket, wire, build } = pipe(greeting);
      const result = openImap({ resolver: resolver(), createImap: build }, imapSide, login);
      const rejected = expect(result).rejects.toMatchObject({ reason });
      await vi.advanceTimersByTimeAsync(COMMAND_MS + 100);
      await rejected;
      expect(socket.destroyed).toBe(true);
      expect(wire).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('row 43: the overall deadline also covers a stalled folder open', async () => {
    vi.useFakeTimers();
    const client = new FakeImap();
    client.mailboxOpen = async () => new Promise(() => {});
    const pending = openImap(
      { resolver: resolver(), createImap: factory(() => client) },
      imapSide,
      login,
    );
    const rejected = expect(pending).rejects.toMatchObject({ reason: 'timeout' });
    await vi.advanceTimersByTimeAsync(COMMAND_MS);
    await rejected;
    expect(client.closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('row 44: authenticates and sends an encoded EXAMINE for the exact folder through the checked IP', async () => {
    const folder = 'A "quoted" café & % * \\ inbox';
    const { destinations, wire, socket, build } = pipe('* OK greeting\r\n', (line) => {
      const [tag, command] = line.split(' ');
      if (command === 'CAPABILITY')
        return `* CAPABILITY IMAP4rev1 IDLE\r\n${tag} OK capability\r\n`;
      if (command === 'LOGIN') return `${tag} OK login\r\n`;
      if (command === 'EXAMINE')
        return `* 4 EXISTS\r\n* OK [UIDVALIDITY 1234] v\r\n* OK [UIDNEXT 200] n\r\n${tag} OK [READ-ONLY] examined\r\n`;
      return `${tag} BAD unexpected\r\n`;
    });
    const { session, cursor } = await openImap(
      { resolver: resolver(), createImap: build },
      { ...imapSide, folder },
      login,
    );
    try {
      expect(cursor).toEqual({ uidValidity: '1234', lastUid: 199 });
      expect(wire.map((line) => line.split(' ')[1])).toEqual([
        'CAPABILITY',
        'LOGIN',
        'CAPABILITY',
        'EXAMINE',
      ]);
      expect(wire.at(-1)).toContain(String.raw` EXAMINE "A \"quoted\" caf&AOk- &- % * \\ inbox"`);
      expect(destinations).toEqual([
        expect.objectContaining({
          host: '1.1.1.1',
          port: 993,
          secure: true,
          servername: 'imap.example.com',
          tls: expect.objectContaining({
            servername: 'imap.example.com',
            rejectUnauthorized: true,
          }),
        }),
      ]);
    } finally {
      session.close();
    }
    expect(socket.destroyed).toBe(true);
  });

  it.each(['premature-auth', 'read-write', 'missing-uid'] as const)(
    'row 44: refuses a successful-looking connection with %s',
    async (kind) => {
      const client = new FakeImap();
      if (kind === 'premature-auth') client.loginProved = false;
      if (kind === 'read-write') client.readOnly = false;
      if (kind === 'missing-uid') client.uidNext = 0;
      await expect(
        openImap({ resolver: resolver(), createImap: factory(() => client) }, imapSide, login),
      ).rejects.toMatchObject({ reason: 'unavailable' });
      expect(client.closed).toBe(true);
    },
  );

  it('row 45: the real parser closes on an oversized literal announcement before reading its body', async () => {
    const { socket, build } = pipe('* OK greeting\r\n', (line) => {
      const [tag, command] = line.split(' ');
      if (command === 'CAPABILITY') return `* CAPABILITY IMAP4rev1\r\n${tag} OK capability\r\n`;
      if (command === 'LOGIN') return `${tag} OK login\r\n`;
      if (command === 'EXAMINE')
        return `* OK [UIDVALIDITY 1] v\r\n* OK [UIDNEXT 102] n\r\n${tag} OK [READ-ONLY] examined\r\n`;
      if (command === 'UID') return '* 1 FETCH (UID 101 BODY[]<0> {1002}\r\n';
      return `${tag} BAD unexpected\r\n`;
    });
    const { session } = await openImap(
      { resolver: resolver(), createImap: build },
      imapSide,
      login,
    );
    session.client.limitLiteral(1001);
    try {
      await expect(
        session.run(async () => {
          for await (const _ of session.client.fetch(
            '101',
            { source: { start: 0, maxLength: 1001 } },
            { uid: true },
          )) {
            throw new Error('the parser received a body');
          }
        }, 500),
      ).rejects.toMatchObject({ reason: 'unavailable' });
      expect(socket.destroyed).toBe(true);
    } finally {
      session.close();
    }
  });

  it('row 49: only exact login and TLS failures are permanent', () => {
    const imapReason = (error: unknown) => imapError(error).reason;
    const no = { authenticationFailed: true, responseStatus: 'NO' };
    expect(imapReason({ ...no, serverResponseCode: 'AUTHENTICATIONFAILED' })).toBe('login');
    expect(imapReason({ ...no, serverResponseCode: 'UNAVAILABLE', message: PASSWORD })).toBe(
      'unavailable',
    );
    expect(
      imapReason({ ...no, responseStatus: 'BAD', serverResponseCode: 'AUTHENTICATIONFAILED' }),
    ).toBe('unavailable');
    expect(imapReason({ code: 'ECONNRESET', tlsFailed: true })).toBe('unavailable');
    expect(imapReason({ code: 'ERR_TLS_CERT_ALTNAME_INVALID', message: PASSWORD })).toBe('tls');
    expect(imapError({ code: 'ERR_TLS_CERT_ALTNAME_INVALID' })).toBeInstanceOf(
      ImapCertificateRefused,
    );
    expect(imapError({ tlsFailed: true })).not.toBeInstanceOf(ImapCertificateRefused);
  });

  it('row 55: stopping an IDLE and a polling connection leaves no timer', async () => {
    vi.useFakeTimers();
    const abort = new AbortController();
    const clients = [new FakeImap(), new FakeImap()];
    clients[1]?.capabilities.clear();
    const waits = clients.map((client) =>
      new ImapSession(factory(() => client)({}), abort.signal).wait().catch(() => undefined),
    );
    await vi.advanceTimersByTimeAsync(1);
    expect(vi.getTimerCount()).toBe(2);
    abort.abort();
    await Promise.all(waits);
    expect(clients.every(({ closed }) => closed)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('row 56: a server without IDLE waits 60 seconds before polling', async () => {
    vi.useFakeTimers();
    const client = new FakeImap();
    client.capabilities.clear();
    const session = new ImapSession(factory(() => client)({}));
    const ready = vi.fn();
    const waiting = session.wait().then(ready);
    client.exists(102);
    await vi.advanceTimersByTimeAsync(POLL_MS - 1);
    expect(ready).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await waiting;
    expect(ready).toHaveBeenCalledOnce();
    expect(client.pendingIdle).toBeUndefined();
    session.close();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the pinned wire behavior', () => {
  afterEach(() => vi.useRealTimers());

  it('row 43: the installed adapter version matches the exact pin', () => {
    const require = createRequire(import.meta.url);
    const installed = require('imapflow/package.json').version;
    const pinned = require('../../package.json').dependencies.imapflow;
    expect(installed).toBe('2.10.2');
    expect(installed).toBe(pinned);
  });

  it('row 55: worker lifecycle entry points fit in one short function each', () => {
    for (const entry of [watchMailbox, startMailboxReader])
      expect(entry.toString().split('\n').length, entry.name).toBeLessThanOrEqual(55);
  });

  it('row 49: the STARTTLS upgrade happens before authentication', async () => {
    let upgraded = false;
    const { build, wire, destinations } = pipe(
      '* OK greeting\r\n',
      (line) => {
        const [tag, command] = line.split(' ');
        if (command === 'STARTTLS') return `${tag} OK upgrade\r\n`;
        if (command === 'LOGIN' && !upgraded) return `${tag} NO [AUTHENTICATIONFAILED] refused\r\n`;
        return folderReply(line, 101, upgraded ? 'IMAP4rev1' : 'IMAP4rev1 STARTTLS');
      },
      () => {
        upgraded = true;
      },
    );
    const { session } = await openImap(
      { resolver: resolver(), createImap: build },
      { ...imapSide, port: 143, security: 'starttls' },
      login,
    );
    try {
      expect(destinations[0]).toMatchObject({
        host: '1.1.1.1',
        secure: false,
        servername: 'imap.example.com',
      });
      expect(wire.map((line) => line.split(' ')[1])).toEqual([
        'CAPABILITY',
        'STARTTLS',
        'CAPABILITY',
        'LOGIN',
        'CAPABILITY',
        'EXAMINE',
      ]);
    } finally {
      session.close();
    }
  });

  it('row 49: missing STARTTLS capability never sends authentication', async () => {
    const { build, wire, socket } = pipe(
      '* OK greeting\r\n',
      (line) => folderReply(line, 101),
      () => {
        throw new Error('no STARTTLS capability');
      },
    );
    await expect(
      openImap(
        { resolver: resolver(), createImap: build },
        { ...imapSide, port: 143, security: 'starttls' },
        login,
      ),
    ).rejects.toMatchObject({ reason: 'tls' });
    expect(wire.map((line) => line.split(' ')[1])).toEqual(['CAPABILITY']);
    expect(socket.destroyed).toBe(true);
  });

  it('row 56: a responsive quiet peer has its real IDLE interrupted by STATUS twice', async () => {
    vi.useFakeTimers();
    let idleTag: string | undefined;
    const { build, wire, socket } = pipe('* OK greeting\r\n', (line) => {
      const [tag, command] = line.split(' ');
      if (command === 'IDLE') {
        idleTag = tag;
        return '+ idling\r\n';
      }
      if (line === 'DONE') return `${idleTag} OK idle finished\r\n`;
      if (command === 'STATUS')
        return `* STATUS INBOX (UIDVALIDITY 1 UIDNEXT 101)\r\n${tag} OK status\r\n`;
      return folderReply(line, 101, 'IMAP4rev1 IDLE');
    });
    const opening = openImap({ resolver: resolver(), createImap: build }, imapSide, login);
    await vi.advanceTimersByTimeAsync(10);
    const { session } = await opening;
    try {
      for (let cycle = 1; cycle <= 2; cycle++) {
        const checked = session.wait().then(() => session.status('INBOX'));
        void checked.catch(() => undefined);
        await vi.advanceTimersByTimeAsync(POLL_MS + 100);
        expect(wire.filter((line) => line.includes(' STATUS '))).toHaveLength(cycle);
        await expect(checked).resolves.toEqual({ uidValidity: '1', lastUid: 100 });
        expect(socket.destroyed).toBe(false);
      }
    } finally {
      session.close();
      await vi.advanceTimersByTimeAsync(10);
    }
    expect(vi.getTimerCount()).toBe(0);
  });
});
