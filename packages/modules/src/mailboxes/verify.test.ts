import type { Socket } from 'node:net';
import { Duplex } from 'node:stream';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { connect } from './connect.ts';
import { connectInput, type Fixture, member, resolver, start } from './test/fixture.ts';
import { type Deps, productionDeps, reasonOf } from './transport.ts';

/** An in-memory SMTP peer after TLS, connected to the real mail library without opening a socket. */
function peer(authReply: string | false | null, rejectedSend = false, acceptedSend = false) {
  const commands: string[] = [];
  const ehlo = Promise.withResolvers<void>();
  const auth = Promise.withResolvers<void>();
  const socket = Object.assign(
    new Duplex({
      autoDestroy: false,
      read() {},
      write(chunk: Buffer, _encoding, done) {
        const command = chunk.toString().trim().split(' ')[0] ?? '';
        commands.push(command);
        if (command === 'EHLO') {
          this.push(
            authReply === false ? '250 OK\r\n' : '250-smtp.example.com\r\n250 AUTH PLAIN\r\n',
          );
          ehlo.resolve();
        }
        if (command === 'AUTH') {
          if (authReply) this.push(`${authReply}\r\n`);
          auth.resolve();
        }
        if (command === 'MAIL' && rejectedSend) this.push('550 Sender refused\r\n');
        if (acceptedSend) {
          if (command === 'MAIL' || command === 'RCPT') this.push('250 Accepted\r\n');
          if (command === 'DATA') this.push('354 Send data\r\n');
          if (command === '.' || chunk.toString().includes('\r\n.\r\n'))
            this.push('250 Queued\r\n');
        }
        // Deliberately leave QUIT unanswered and keep the read half open.
        done();
      },
    }),
    { setTimeout() {} },
  );
  socket.push('220 SMTP ready\r\n');
  const deps: Deps = {
    resolver: resolver(),
    createTransport: (options) =>
      productionDeps.createTransport({
        ...options,
        connection: socket as unknown as Socket,
        secured: true,
      }),
  };
  return { commands, deps, socket, ehlo: ehlo.promise, auth: auth.promise };
}

it('row 22: accepted DATA closes the actual socket before send resolves', async () => {
  const smtp = peer('235 Login successful', false, true);
  const settled = vi.fn();
  try {
    await sendToPeer(smtp, settled);
    expect(settled).toHaveBeenCalledExactlyOnceWith('passed', true);
    expect(smtp.commands.slice(0, 5)).toEqual(['EHLO', 'AUTH', 'MAIL', 'RCPT', 'DATA']);
  } finally {
    smtp.socket.destroy();
  }
});

async function sendToPeer(
  smtp: ReturnType<typeof peer>,
  settled: (result: string, closed: boolean) => void,
) {
  const transport = smtp.deps.createTransport({
    secure: true,
    auth: { user: 'person', pass: 'test' },
  });
  try {
    await transport.sendMail({
      from: 'sender@example.test',
      to: 'recipient@example.test',
      text: 'hello',
    });
    settled('passed', smtp.socket.closed);
  } catch (error) {
    settled(reasonOf(error), smtp.socket.closed);
  } finally {
    transport.close();
  }
}

it.each([
  ['continuing AUTH', null, false, 'timeout'],
  ['rejected send', '235 Login successful', true, 'unavailable'],
  ['missing AUTH', false, true, 'unavailable'],
] as const)(
  'rows 22 and 37: %s closes SMTP before send settles',
  async (_name, reply, rejected, reason) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const smtp = peer(reply, rejected);
    const settled = vi.fn();
    const pending = sendToPeer(smtp, settled);
    try {
      await (reply === false ? smtp.ehlo : smtp.auth);
      if (reply === null) {
        for (let second = 0; second < 19; second++) {
          smtp.socket.push('235-Still working\r\n');
          await vi.advanceTimersByTimeAsync(1000);
        }
        expect(settled).not.toHaveBeenCalled();
      }
      await nextTurn();
      await vi.advanceTimersByTimeAsync(1150);
      expect(settled).toHaveBeenCalledExactlyOnceWith(reason, true);
      if (reply === false) expect(smtp.commands).toEqual(['EHLO']);
      if (rejected && reply !== false) expect(smtp.commands).toContain('MAIL');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      smtp.socket.destroy();
      await nextTurn();
      await vi.runOnlyPendingTimersAsync();
      await pending;
      vi.useRealTimers();
    }
  },
);

function verify({ deps }: ReturnType<typeof peer>, settled: (answer: string) => void) {
  const transport = deps.createTransport({ secure: true, auth: { user: 'person', pass: 'test' } });
  return transport
    .verify()
    .then(
      () => settled('passed'),
      (error: unknown) => settled(reasonOf(error)),
    )
    .finally(() => transport.close());
}

describe('production SMTP verification', () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await start();
  });
  afterAll(() => f.close());
  beforeEach(async () => {
    await f.sql('delete from mailbox_connection');
  });

  const input = connectInput({ smtp: { host: 'smtp.example.com', port: 465, security: 'tls' } });

  it('row 29: a peer without AUTH cannot produce a stored mailbox', async () => {
    const { commands, deps, socket } = peer(false);
    try {
      const answer = await connect(deps, f.ctx(member), input).catch((error: unknown) => error);
      expect(await f.sql('select id from mailbox_connection')).toEqual([]);
      expect(answer).toMatchObject({ name: 'MailboxRefused', reason: 'unavailable' });
      expect(commands).not.toContain('AUTH');
    } finally {
      socket.destroy();
    }
  });

  it('row 22: verification closes the actual connection before returning when QUIT goes unanswered', async () => {
    const { commands, deps, socket } = peer('235 Login successful');
    try {
      await expect(connect(deps, f.ctx(member), input)).resolves.toMatchObject({
        state: 'connected',
      });
      expect(commands).toEqual(['EHLO', 'AUTH', 'QUIT']);
      expect(socket.closed).toBe(true);
    } finally {
      socket.destroy();
    }
  });

  it.each(['250 Generic success', '2350 Invalid code', '235-First line\r\n250 Last line'])(
    'row 29: a success-looking AUTH reply (%s) cannot store a mailbox',
    async (reply) => {
      const { deps, socket } = peer(reply);
      try {
        await expect(connect(deps, f.ctx(member), input)).rejects.toMatchObject({
          name: 'MailboxRefused',
          reason: 'unavailable',
        });
        expect(await f.sql('select id from mailbox_connection')).toEqual([]);
      } finally {
        socket.destroy();
      }
    },
  );
});

it.each([
  { refusal: 'without AUTH', reply: false as const, reason: 'unavailable' },
  { refusal: 'with rejected AUTH', reply: '535 Login rejected', reason: 'login' },
])(
  'row 22: verification $refusal closes the socket and clears timers',
  async ({ reply, reason }) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const smtp = peer(reply);
    const settled = vi.fn();
    const pending = verify(smtp, settled);
    try {
      await (reply === false ? smtp.ehlo : smtp.auth);
      await nextTurn();
      await vi.advanceTimersByTimeAsync(100);
      expect(settled).toHaveBeenCalledExactlyOnceWith(reason);
      expect(smtp.socket.closed).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      smtp.socket.destroy();
      await pending;
      vi.useRealTimers();
    }
  },
);

it('row 37: an active peer cannot extend the overall verification deadline', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  const smtp = peer(null);
  const settled = vi.fn();
  const pending = verify(smtp, settled);
  try {
    await smtp.auth;
    for (let seconds = 0; seconds < 19; seconds++) {
      smtp.socket.push('235-Still working\r\n');
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1100);
    expect(settled).toHaveBeenCalledExactlyOnceWith('timeout');
    expect(smtp.socket.closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    smtp.socket.destroy();
    await pending;
    vi.useRealTimers();
  }
});
