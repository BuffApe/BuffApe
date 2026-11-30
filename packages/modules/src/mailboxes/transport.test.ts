import { expect, it, vi } from 'vitest';
import { type Deps, guardSide, SMTP_PORTS, transportOptions, withTransport } from './transport.ts';

it('a missing first DNS answer never supplies an undefined host to the mail connector', async () => {
  const side = { host: 'smtp.example.com', port: 587 };
  const address = '8.8.8.8';
  const entry = { address, family: 4 };
  const answers = new Array<typeof entry>(2);
  answers[1] = entry;
  const createTransport = vi.fn<Deps['createTransport']>(() => ({
    verify: async () => true,
    sendMail: async () => ({}),
    close: () => undefined,
  }));
  const deps: Deps = { resolver: async () => answers, createTransport };
  const dial = async () => {
    const to = await guardSide(deps, side, SMTP_PORTS);
    const options = transportOptions(
      to,
      'starttls',
      { user: 'person', pass: 'test' },
      'example.com',
    );
    return withTransport(deps, options, (transport) => transport.verify());
  };
  await expect(dial()).rejects.toMatchObject({ reason: 'unresolved' });
  expect(createTransport).not.toHaveBeenCalled();

  answers[0] = entry;
  await expect(dial()).resolves.toBe(true);
  expect(createTransport).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ host: address }),
  );
});
