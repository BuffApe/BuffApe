import { PassThrough, Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@buffcore/modules/identity', () => ({
  addOwner: vi.fn(async (_ctx: unknown, input: { email: string }, ask: () => Promise<string>) => {
    await ask();
    return { userId: 'made-up-id', email: input.email };
  }),
}));

const { askPassword, ownerAdd } = await import('./commands/owner.ts');
const { addOwner } = await import('@buffcore/modules/identity');
const { consoleAddress } = await import('./commands/console-address.ts');

/** A terminal: what is typed comes in; what the command writes is kept. */
function terminal() {
  const input = Object.assign(new PassThrough(), { isTTY: true });
  const output = new PassThrough();
  let shown = '';
  output.on('data', (chunk: Buffer) => {
    shown += chunk.toString();
  });
  return { input, output, shown: () => shown };
}

describe('ape owner add: the password', () => {
  it('is asked twice on a terminal and never shown', async () => {
    const { input, output, shown } = terminal();
    const asked = askPassword(input, output);
    input.write('made-up-password\r');
    await vi.waitFor(() => expect(shown()).toContain('Again: '), { timeout: 5000 });
    input.write('made-up-password\r');
    await expect(asked).resolves.toBe('made-up-password');
    expect(shown()).toContain('Their password (not shown): ');
    expect(shown()).not.toContain('made-up');
  });

  it('must be the same twice', async () => {
    const { input, output, shown } = terminal();
    const asked = askPassword(input, output);
    input.write('made-up-password\r');
    await vi.waitFor(() => expect(shown()).toContain('Again: '), { timeout: 5000 });
    input.write('another-password\r');
    await expect(asked).rejects.toThrow('The two passwords differ: nobody was added.');
  });

  it('is the first line of the input without a terminal, and refused when there is none', async () => {
    const out = new PassThrough();
    await expect(askPassword(Readable.from(['made-up-password\nrest\n']), out)).resolves.toBe(
      'made-up-password',
    );
    await expect(askPassword(Readable.from([]), out)).rejects.toThrow(
      /No password: run this in a terminal/,
    );
  });
});

describe('ape owner add', () => {
  it('adds the Owner through identity, says where to sign in, and closes the app', async () => {
    const close = vi.fn();
    const app = {
      ctx: () => ({}),
      env: { APE_ADMIN_URL: 'https://192.0.2.10' },
      product: {},
      close,
    };
    const log: string[] = [];
    const password = vi.fn(async () => 'made-up-password');
    await ownerAdd(
      'ada@example.test',
      { another: true },
      { root: '/product', open: async () => app as never, password, log: (l) => log.push(l) },
    );
    expect(addOwner).toHaveBeenCalledWith(
      {},
      { email: 'ada@example.test', another: true },
      password,
    );
    expect(password).toHaveBeenCalledOnce();
    expect(log.join('\n')).toContain(
      'ada@example.test is an Owner. They sign in at https://192.0.2.10',
    );
    expect(log.join('\n')).not.toContain('made-up-password');
    expect(close).toHaveBeenCalled();
  });

  it("says to sign in at /app when a package answers the product's root", async () => {
    const app = {
      ctx: () => ({}),
      env: { APE_ADMIN_URL: 'https://192.0.2.10/' },
      product: { root: 'site' },
      close: vi.fn(),
    };
    const log: string[] = [];
    await ownerAdd(
      'ada@example.test',
      {},
      {
        root: '/product',
        open: async () => app as never,
        password: async () => 'made-up-password',
        log: (l) => log.push(l),
      },
    );
    expect(log.join('\n')).toContain('They sign in at https://192.0.2.10/app with');
    expect(consoleAddress('http://127.0.0.1:4301', undefined)).toBe('http://127.0.0.1:4301');
    expect(consoleAddress('http://127.0.0.1:4301', 'site')).toBe('http://127.0.0.1:4301/app');
  });
});
