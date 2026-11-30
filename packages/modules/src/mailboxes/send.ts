import { uuidv7 } from '@buffcore/db';
import {
  AppError,
  BARE_ADDRESS,
  type Ctx,
  cleanFromName,
  type OutgoingMail,
  validateHeaders,
} from '@buffcore/server';
import type { SendMailOptions } from 'nodemailer';
import { mailboxSettings } from './config.ts';
import { domainOfMailbox } from './connect.ts';
import { MailboxConnection, type SmtpSide } from './entities.ts';
import { isReason, type MailboxReason, refuse } from './refusal.ts';
import {
  type Deps,
  guardSide,
  reasonOf,
  SMTP_PORTS,
  transportOptions,
  withTransport,
} from './transport.ts';
import { ownedView, withOwnedMailbox } from './view.ts';

/** What one send carries. Nothing else in the input is read: the sender is always the mailbox. */
export interface MailboxMail {
  to: string;
  subject: string;
  html: string;
  text: string;
  fromName?: string;
  replyTo?: string;
  inReplyTo?: string;
  references?: readonly string[];
}

/** A failure that says the mailbox itself is the problem: a refused login, or a host the guard refuses. */
const MARKS: readonly MailboxReason[] = ['login', 'private', 'port', 'name'];

const isText = (v: unknown): v is string => typeof v === 'string';

/** Snapshot the entries that fit, counting the single space between consecutive IDs. */
function readReferences(value: unknown, budget: number): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) return refuse('name');
  const references: string[] = [];
  let bytes = 0;
  for (let index = 0, length = value.length; index < length; index++) {
    const entry: unknown = value[index];
    if (!isText(entry)) return refuse('name');
    bytes += Buffer.byteLength(entry) + (index === 0 ? 0 : 1);
    if (bytes > budget) return refuse('size');
    references.push(entry);
  }
  return references;
}

/** The mail as checked: one bare recipient, headers through `validateHeaders`, within the size. */
function checked(ctx: Ctx, raw: MailboxMail): OutgoingMail {
  const mail = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<MailboxMail>;
  const { to, subject, html, text, fromName, replyTo, inReplyTo, references } = mail;
  if (!isText(subject) || !isText(html) || !isText(text)) return refuse('name');
  if (!isText(to) || to.length > 254 || !BARE_ADDRESS.test(to)) return refuse('name');
  const { maxMailBytes } = mailboxSettings(ctx.app);
  let bytes = 0;
  for (const value of [to, subject, html, text, fromName, replyTo, inReplyTo]) {
    if (value === undefined) continue;
    if (!isText(value)) return refuse('name');
    bytes += Buffer.byteLength(value);
  }
  if (bytes > maxMailBytes) return refuse('size');
  const refs = readReferences(references, maxMailBytes - bytes);
  const out: OutgoingMail = {
    to,
    subject,
    html,
    text,
    ...(fromName === undefined ? {} : { fromName }),
    ...(replyTo === undefined ? {} : { replyTo }),
    ...(inReplyTo === undefined ? {} : { inReplyTo }),
    ...(refs ? { references: refs } : {}),
  };
  try {
    validateHeaders(out);
  } catch {
    return refuse('name');
  }
  return out;
}

/** Send one mail as the mailbox, on one connection to the checked IP. Returns the Message-ID. */
export async function send(deps: Deps, ctx: Ctx, id: string, raw: MailboxMail): Promise<string> {
  const view = await ownedView(ctx, id);
  if (!view || view.state === 'off' || !view.smtp) return refuse('unavailable');
  // A mailbox that needs attention is not tried again: the person connects it anew.
  if (view.state === 'needs_attention') return refuse(view.reason ?? 'unavailable');
  const mail = checked(ctx, raw);
  let messageId: string;
  try {
    const to = await guardSide(deps, view.smtp, SMTP_PORTS);
    const fresh = await sendSettings(ctx, id, view.smtp);
    const domain = domainOfMailbox(fresh.address);
    messageId = `<${uuidv7()}@${domain}>`;
    const options = transportOptions(to, fresh.security, fresh.login, domain);
    await withTransport(deps, options, (transport) =>
      transport.sendMail(message(fresh.address, mail, messageId)),
    );
  } catch (error) {
    if (error instanceof AppError && error.code === 'forbidden') throw error;
    const reason = reasonOf(error);
    if (MARKS.includes(reason)) await mark(ctx, id, reason);
    ctx.log.warn({ mailbox: { id, event: 'send failed', reason } }, 'mailbox send failed');
    return refuse(reason);
  }
  await update(ctx, id, {});
  return messageId;
}

async function sendSettings(ctx: Ctx, id: string, checkedSide: SmtpSide) {
  const settings = await withOwnedMailbox(ctx, id, async (em) => {
    const { mailAddress, smtp, state, reason, loginName, loginSecret, secretKind } =
      await em.findOneOrFail(
        MailboxConnection,
        { id },
        {
          fields: [
            'mailAddress',
            'smtp',
            'state',
            'reason',
            'loginName',
            'loginSecret',
            'secretKind',
          ],
        },
      );
    if (state === 'needs_attention') return refuse(isReason(reason) ? reason : 'unavailable');
    if (
      !smtp ||
      state === 'off' ||
      secretKind !== 'password' ||
      smtp.host !== checkedSide.host ||
      smtp.port !== checkedSide.port ||
      smtp.security !== checkedSide.security
    )
      return refuse('unavailable');
    return {
      address: mailAddress,
      security: smtp.security,
      login: { user: loginName, pass: loginSecret },
    };
  });
  if (!settings) return refuse('unavailable');
  return settings;
}

/** What the library is given: From is the mailbox's own address, the envelope the mailbox and one recipient. */
function message(address: string, mail: OutgoingMail, messageId: string): SendMailOptions {
  return {
    from: mail.fromName === undefined ? address : { name: cleanFromName(mail.fromName), address },
    to: mail.to,
    envelope: { from: address, to: [mail.to] },
    ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
    ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo } : {}),
    ...(mail.references ? { references: [...mail.references] } : {}),
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    messageId,
  };
}

/** A write on its own connection, so a caller's rolled-back transaction cannot undo what was learned. */
const update = (
  ctx: Ctx,
  id: string,
  fields: { state?: 'needs_attention'; reason?: MailboxReason },
) =>
  ctx.app.orm.em
    .fork()
    .nativeUpdate(MailboxConnection, { id }, { ...fields, checkedAt: new Date() })
    .catch(() => 0);

const mark = (ctx: Ctx, id: string, reason: MailboxReason) =>
  update(ctx, id, { state: 'needs_attention', reason });
