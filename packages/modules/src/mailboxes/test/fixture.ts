import { isIP } from 'node:net';
import { runSeeds } from '@buffcore/db';
import {
  type Actor,
  type App,
  type Contribution,
  type Ctx,
  defineModule,
  type Resolver,
} from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import type { SendMailOptions, SMTPTransportOptions } from 'nodemailer';
import { closeAuth } from '../../identity/auth.ts';
import { Account } from '../../identity/entities.ts';
import { MINIMAL } from '../../identity/seeds.ts';
import { buffcoreModules } from '../../index.ts';
import type { MailboxConfig } from '../config.ts';
import type { ConnectInput } from '../input.ts';
import type { Deps } from '../transport.ts';
import { errorFields } from './error-fields.ts';
import { FakeImap, factory } from './imap.ts';

/** Made-up values only. Public addresses, because the guard refuses every private range. */
export const PASSWORD = 'pw-Xq7made-up-password-A1';
export const LOGIN = 'login.person.zz';
export const ADDRESS = 'someone@mail.example.com';
export const HOSTS: Record<string, string> = {
  'smtp.example.com': '8.8.8.8',
  'imap.example.com': '1.1.1.1',
  'other.example.com': '9.9.9.9',
};
export const ACCOUNT = MINIMAL.account.id;
export const OTHER_ACCOUNT = '01928c6e-0000-7000-8000-0000000000bb';

export const owner: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
export const member: Actor = { kind: 'member', id: MINIMAL.member.id, accountIds: [ACCOUNT] };
export const stranger: Actor = {
  kind: 'member',
  id: '01928c6e-0000-7000-8000-0000000000cc',
  accountIds: [OTHER_ACCOUNT],
};

/** A resolver that answers from `HOSTS` (or `answers`), counting its asks by host. */
export function resolver(answers: Record<string, string[]> = {}) {
  const asked: string[] = [];
  const fn: Resolver = async (host) => {
    asked.push(host);
    const found = answers[host] ?? (HOSTS[host] ? [HOSTS[host]] : []);
    return found.map((address) => ({ address, family: isIP(address) }));
  };
  return Object.assign(fn, { asked });
}

/** A stand-in for the mail library: records what it was given and fails when told to. */
export function fakeMail(lookup: Resolver = resolver()) {
  const seen = {
    options: [] as SMTPTransportOptions[],
    verified: 0,
    sent: [] as SendMailOptions[],
    closed: 0,
  };
  const fail: { verify?: unknown; send?: unknown } = {};
  const deps: Deps = {
    resolver: lookup,
    createImap: factory(() => new FakeImap()),
    createTransport(options) {
      seen.options.push(options);
      return {
        async verify() {
          seen.verified++;
          if (fail.verify) throw fail.verify;
          return true;
        },
        async sendMail(message) {
          seen.sent.push(message);
          if (fail.send) throw fail.send;
          return { messageId: String(message.messageId) };
        },
        close() {
          seen.closed++;
        },
      };
    },
  };
  return { deps, seen, fail };
}

/** Hold each connect at SMTP verification, after the limit pre-check. */
export function pausedMail(expected: number) {
  const fixture = fakeMail();
  const create = fixture.deps.createTransport;
  const ready = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  let arrived = 0;
  fixture.deps.createTransport = (options) => {
    const transport = create(options);
    return {
      ...transport,
      async verify() {
        if (++arrived === expected) ready.resolve();
        await resume.promise;
        return transport.verify();
      },
    };
  };
  return { ...fixture, ready: ready.promise, resume: resume.resolve };
}

/** What a library throws: its own error with a code, and text that quotes what it must not. */
export const libraryError = (code: string, text = `${PASSWORD} ${ADDRESS} 535 5.7.8 bad`) =>
  Object.assign(new Error(text), { code, ...(code === 'EAUTH' ? { responseCode: 535 } : {}) });

export const connectInput = (extra: Partial<ConnectInput> = {}): ConnectInput => ({
  account: ACCOUNT,
  address: ADDRESS,
  username: LOGIN,
  password: PASSWORD,
  smtp: { host: 'smtp.example.com', port: 587, security: 'starttls' },
  ...extra,
});

export const mail = {
  to: 'friend@elsewhere.example.org',
  subject: 'Hello there',
  html: '<p>Hi</p>',
  text: 'Hi',
};

/** Every line a context's logger was given, as text, to search. */
export function logged() {
  const lines: unknown[][] = [];
  const log = new Proxy({} as App['log'], {
    get: (_t, level) =>
      level === 'child' ? () => log : (...args: unknown[]) => void lines.push([level, ...args]),
  });
  return { log, text: () => JSON.stringify(lines, errorFields) };
}

export interface Fixture {
  t: TestApp;
  ctx: (actor?: Actor | null, extra?: Partial<Ctx>) => Ctx;
  sql: <R>(query: string, params?: unknown[]) => Promise<R[]>;
  close: () => Promise<void>;
}

/** A test app with the mailboxes feature on, seeded, on its own database. */
export async function start(
  settings: MailboxConfig = {},
  contributes: Contribution[] = [],
): Promise<Fixture> {
  const product = {
    name: 'test',
    buffcore: '0.8.0',
    platforms: ['web'],
    locales: ['en', 'es'],
    features: ['mailboxes'],
  } as const;
  const t = await createTestApp({
    modules: [
      ...buffcoreModules(product as never),
      defineModule({ key: 'mailbox-test', description: 'Test hook', contributes }),
    ],
    product: product as never,
    settings: { mailboxes: settings },
  });
  const em = t.app.orm.em.fork();
  await runSeeds(em, 'minimal', t.app.seedSets(), t.app);
  em.create(Account, { id: OTHER_ACCOUNT, kind: 'default', displayId: 'A-MAILBOX02' });
  await em.flush();
  return {
    t,
    ctx: (actor = owner, extra = {}) => ({ ...t.app.ctx({ actor }), ...extra }),
    sql: (query, params = []) => t.app.orm.em.fork().execute(query, params),
    close: async () => {
      await closeAuth(t.app);
      await t.close();
    },
  };
}
