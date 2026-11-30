import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { productionSetup } from '@buffcore/config';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { App } from './app.ts';
import { AppError, forbidden } from './errors.ts';
import { requireSystemFlowAccount } from './flow-context.ts';
import { ACCOUNT_ID, BARE_ADDRESS, cleanFromName } from './mail-from.ts';

export interface OutgoingMail {
  to: string;
  subject: string;
  html: string;
  text: string;
  /**
   * The name this one email shows as its sender, plain text: BuffCore cleans and quotes it. The
   * address stays the email service's.
   */
  fromName?: string;
  /**
   * One bare address to send this email as, instead of the service's own. Set by a product's own
   * code, never from an end user's text. Refused unless it is the service's address or on a domain
   * verified at the service (Amazon SES lists its verified domains; Resend and SMTP have none).
   */
  from?: string;
  /**
   * The account this email is sent for (its ID: a lower-case UUID), set by a product's own code.
   * Amazon SES gives each account its own tenant and tags the send with it, so its bounces and
   * complaints name it; Resend and SMTP carry it unchanged and ignore it.
   */
  account?: string;
  /** One bare email address for replies. */
  replyTo?: string;
  /** The Message-ID (`<local@domain>`) this email answers. */
  inReplyTo?: string;
  /** The conversation's Message-IDs, oldest first. */
  references?: readonly string[];
  /** An HTTPS unsubscribe URL for bulk and marketing mail. */
  listUnsubscribe?: { url: string; oneClick?: boolean };
  /** The template key, for the delivery log and the development viewer. */
  template?: string;
  /**
   * The same on every try of the job that sends it (`ctx.job.key`): the provider's idempotency
   * key, so a job run again after a crash doesn't send it twice.
   */
  idempotencyKey?: string;
}

const devDir = () => join(process.cwd(), '.ape', 'emails');

const replyAddress = z.email();

/** A header line stays under SES's 996 and SMTP's 998 characters: the name and brackets take under 30. */
const MAX_UNSUBSCRIBE_URL = 900;

/** The unsubscribe headers providers can add to a message. */
export function listUnsubscribeHeaders({ listUnsubscribe }: OutgoingMail) {
  if (listUnsubscribe === undefined) return undefined;
  const url = listUnsubscribe?.url;
  if (
    typeof url !== 'string' ||
    url.length > MAX_UNSUBSCRIBE_URL ||
    /%(?![0-9a-f]{2})/i.test(url) ||
    !/^https:\/\/[^/]/i.test(url) ||
    !/^[!-~]+$/.test(url) ||
    /[<>"\\]/.test(url) ||
    !URL.canParse(url)
  ) {
    throw new AppError({
      code: 'validation_failed',
      status: 400,
      messageKey: 'core.mail.invalidListUnsubscribe',
    });
  }
  return {
    'List-Unsubscribe': `<${url}>`,
    ...(listUnsubscribe.oneClick === true
      ? { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
      : {}),
  };
}

/** Header values are checked before a provider, outbox or development file can receive them. */
export function validateHeaders(mail: OutgoingMail): void {
  listUnsubscribeHeaders(mail);
  for (const field of ['to', 'from', 'fromName', 'subject'] as const) {
    const value = mail[field];
    if (typeof value === 'string' && /[\r\n\0]/.test(value)) {
      throw new Error(`Email ${field} cannot contain CR, LF or NUL`);
    }
  }
  if (mail.from !== undefined && !BARE_ADDRESS.test(mail.from)) {
    throw new Error('Email from must be one bare email address');
  }
  if (mail.fromName !== undefined) cleanFromName(mail.fromName);
  if (mail.account !== undefined && !ACCOUNT_ID.test(String(mail.account))) {
    throw new Error('Email account must be an account ID');
  }
  const ids = [mail.inReplyTo, ...(mail.references ?? [])];
  for (const value of [mail.replyTo, ...ids]) {
    if (value !== undefined && /[\r\n\0]/.test(value)) {
      throw new Error('Email threading headers cannot contain CR, LF or NUL');
    }
  }
  if (mail.replyTo !== undefined && !replyAddress.safeParse(mail.replyTo).success) {
    throw new Error('Email replyTo must be one email address');
  }
  for (const id of ids) {
    if (id !== undefined && !/^<[^<>\s@,"]+@[^<>\s@,"]+>$/.test(id)) {
      throw new Error('Email threading Message-ID must have the form <local@domain>');
    }
  }
}

/**
 * The one send path for email. The email service that's on sends it (the `server.sendMail` hook,
 * answered by `notifications`) and its message ID comes back. With none on, tests keep messages
 * in `app.outbox`, development writes them to `.ape/emails` (see `/dev/emails`), and
 * production refuses; those answer null.
 */
export async function sendMail(app: App, mail: OutgoingMail): Promise<string | null> {
  checkMailScope(app, mail);
  validateHeaders(mail);
  const id = await app.hooks.first('server.sendMail', app, mail);
  if (id !== null) return id;
  checkMailScope(app, mail);
  const { env } = app;
  if (env.APE_ENV === 'test') {
    app.outbox.push(mail);
    return null;
  }
  if (productionSetup(env.APE_ENV)) throw new Error('No email service is on (Admin › Services)');
  await mkdir(devDir(), { recursive: true });
  checkMailScope(app, mail);
  const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${(mail.template ?? 'email').replace(/\W+/g, '-')}.json`;
  await writeFile(join(devDir(), name), JSON.stringify(mail, null, 2));
  app.log.info({ email: { template: mail.template, file: name } }, 'email written to .ape/emails');
  return null;
}

/** The provider checks the same grant again after resolving its settings. */
export function checkMailScope(app: App, mail: OutgoingMail): void {
  const accountId = requireSystemFlowAccount(app, 'server.send_mail');
  if (accountId && mail.account !== accountId) throw forbidden();
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function devUnsubscribeHeaders(mail: OutgoingMail): string {
  const headers = listUnsubscribeHeaders(mail);
  if (!headers) return '';
  const lines = Object.entries(headers).map(([name, value]) => `${name}: ${escapeHtml(value)}`);
  return `<pre>${lines.join('\n')}</pre>`;
}

/** Development only: read the emails the app "sent". */
export async function devEmailRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get('/dev/emails', async (_request, reply) => {
    const files = (await readdir(devDir()).catch(() => [] as string[]))
      .filter((f) => f.endsWith('.json'))
      .sort()
      .reverse();
    const rows = await Promise.all(
      files.slice(0, 100).map(async (f) => {
        const mail = JSON.parse(await readFile(join(devDir(), f), 'utf8')) as OutgoingMail;
        return `<li><a href="/dev/emails/${encodeURIComponent(f)}">${escapeHtml(mail.subject)}</a> to ${escapeHtml(mail.to)} <small>${escapeHtml(f.slice(0, 19))}</small>${devUnsubscribeHeaders(mail)}</li>`;
      }),
    );
    return reply
      .type('text/html')
      .send(
        `<!doctype html><meta charset="utf-8"><title>Emails</title><h1>Emails</h1><ul>${rows.join('') || '<li>None yet.</li>'}</ul>`,
      );
  });
  fastify.get<{ Params: { file: string } }>('/dev/emails/:file', async (request, reply) => {
    const file = request.params.file;
    if (!/^[\w.-]+\.json$/.test(file)) return reply.status(404).send();
    const mail = JSON.parse(await readFile(join(devDir(), file), 'utf8')) as OutgoingMail;
    return reply.type('text/html').send(mail.html);
  });
}
