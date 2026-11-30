import {
  type App,
  cleanFromName,
  fromAddress,
  fromFor,
  listUnsubscribeHeaders,
  type OutgoingMail,
  redactText,
  type ServiceDef,
} from '@buffcore/server';
import { createTransport } from 'nodemailer';
import { type EmailProvider, testMail } from '../email.ts';

/**
 * SMTP: any mail server, through Nodemailer. One connection per email, closed after it. Plain SMTP
 * reports no deliveries or bounces, so its rows stay sent.
 */

/** TLS from the start; STARTTLS, required; or none, sent in the clear (never in production). */
export const SMTP_SECURITY = ['tls', 'starttls', 'none'] as const;

type Fields = Readonly<Record<string, string>>;

const REFUSED = 'notifications.smtp.refused';

/** Why these fields can't send here, naming the field and never a value (a translation key). */
function refuse(fields: Fields, env: Readonly<{ APE_ENV: string }>): string | undefined {
  const port = fields.port ?? '';
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65_535)
    return `${REFUSED}.port`;
  if (!(SMTP_SECURITY as readonly string[]).includes(fields.security ?? '')) {
    return `${REFUSED}.security`;
  }
  if (Boolean(fields.user) !== Boolean(fields.password)) return `${REFUSED}.login`;
  if (fields.security === 'none' && env.APE_ENV === 'production') return `${REFUSED}.plain`;
  return undefined;
}

/** A connection as the security says. Certificates are always verified. */
const transportOf = (fields: Fields) =>
  createTransport({
    host: fields.host,
    port: Number(fields.port),
    secure: fields.security === 'tls',
    requireTLS: fields.security === 'starttls',
    ignoreTLS: fields.security === 'none',
    ...(fields.user ? { auth: { user: fields.user, pass: fields.password ?? '' } } : {}),
    tls: { rejectUnauthorized: true },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });

/** The from address's domain, for a Message-ID made here. */
const domainOf = (from: string) => /@([^\s<>@]+)>?\s*$/.exec(from)?.[1] ?? 'localhost';

/** The same on every try of the job, so a retry after a lost answer carries the same Message-ID. */
const messageIdOf = (key: string, from: string) =>
  `<${key.replace(/[^\w.-]/g, '')}@${domainOf(from)}>`;

/** The queue ID in the server's reply (`250 2.0.0 Ok: queued as 4C7F2`), when it gives one. */
const queueIdOf = (reply: string | undefined) =>
  reply ? /\bqueued as\s+<?([^\s<>]+)>?/i.exec(reply)?.[1] : undefined;

/** Hide the union of all occurrences in the original text, including touching spans. */
function hideSecrets(text: string, values: readonly string[]): string {
  const spans: [number, number][] = [];
  for (const value of values)
    for (let at = text.indexOf(value); at !== -1; at = text.indexOf(value, at + 1))
      spans.push([at, at + value.length]);
  let out = '';
  let end = 0;
  for (const [start, stop] of spans.sort((a, b) => a[0] - b[0])) {
    if (start > end || end === 0) out += `${text.slice(end, start)}[secret]`;
    end = Math.max(end, stop);
  }
  return out + text.slice(end);
}

/**
 * What failed, ending with the server's reply code and text when it answered (Nodemailer's
 * message does: `Invalid login: 535 5.7.8 …`); never the password or an address.
 */
function reasonOf(error: unknown, fields: Fields): string {
  const message = error instanceof Error ? error.message : String(error);
  const { password } = fields;
  const scrub = (text: string) => (password ? hideSecrets(text, [password]) : text);
  const clean = scrub(message).replace(/\s+/g, ' ').trim();
  const said = `SMTP didn't send the email (${clean})`;
  return redactText(scrub(said)).slice(0, 300);
}

/**
 * What Nodemailer is given for one email. With a `fromName`, the sender is a `{ name, address }`
 * object, so Nodemailer quotes and encodes the name and the address stays the service's.
 */
export function smtpMessage(mail: OutgoingMail, fields: Fields) {
  // A per-mail `from` is only ever the service's own address here: SMTP has no domain list.
  const from = fromFor(fields.from ?? '', mail.from);
  const replyTo = mail.replyTo ?? fields.replyTo;
  const headers = listUnsubscribeHeaders(mail);
  return {
    from:
      mail.fromName === undefined
        ? from
        : { name: cleanFromName(mail.fromName), address: fromAddress(from) },
    to: mail.to,
    ...(replyTo ? { replyTo } : {}),
    ...(mail.inReplyTo !== undefined ? { inReplyTo: mail.inReplyTo } : {}),
    ...(mail.references !== undefined ? { references: [...mail.references] } : {}),
    ...(headers ? { headers } : {}),
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    ...(mail.idempotencyKey ? { messageId: messageIdOf(mail.idempotencyKey, from) } : {}),
  };
}

export const smtp: EmailProvider = {
  async send(_app: Pick<App, 'http'>, mail: OutgoingMail, fields) {
    const message = smtpMessage(mail, fields);
    const transport = transportOf(fields);
    try {
      const info = await transport.sendMail(message);
      return queueIdOf(info.response) ?? info.messageId;
    } catch (error) {
      throw new Error(reasonOf(error, fields));
    } finally {
      transport.close();
    }
  },
};

const field = (name: string) => `admin.services.fields.smtp.${name}`;

/** SMTP as a service in Admin › Services; its test sends an email to the Owner who runs it. */
export const smtpService: ServiceDef = {
  channel: 'email',
  label: 'admin.services.names.smtp',
  note: 'admin.services.notes.smtp',
  fields: {
    host: { label: field('host') },
    port: { label: field('port') },
    security: { label: field('security'), choices: SMTP_SECURITY },
    user: { label: field('user'), optional: true },
    password: { label: field('password'), secret: true, optional: true },
    from: { label: field('from') },
    replyTo: { label: field('replyTo'), optional: true },
  },
  refuse,
  async test(ctx, fields) {
    await smtp.send(ctx.app, await testMail(ctx), fields);
    return { ok: true };
  },
};
