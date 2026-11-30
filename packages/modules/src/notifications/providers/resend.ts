import { randomUUID } from 'node:crypto';
import {
  type App,
  fromFor,
  fromHeader,
  listUnsubscribeHeaders,
  type OutgoingMail,
  redactText,
  type ServiceDef,
} from '@buffcore/server';
import { type EmailProvider, testMail } from '../email.ts';

/** Resend (resend.com): one POST per email; its answer's `id` is the message ID. */
export const RESEND_URL = 'https://api.resend.com/emails';

/** Resend's reason for a refusal, short and free of addresses: it becomes a row's or a test's reason. */
function refusal(status: number, text: string): string {
  let said = '';
  try {
    const body = JSON.parse(text) as { name?: unknown; message?: unknown };
    said = [body.name, body.message].filter((s) => typeof s === 'string').join(': ');
  } catch {
    // not JSON: the status alone says enough
  }
  return redactText(`Resend refused the email (status ${status}${said ? `, ${said}` : ''})`).slice(
    0,
    300,
  );
}

export const resend: EmailProvider = {
  async send(app: Pick<App, 'http'>, mail: OutgoingMail, fields) {
    const headers = {
      ...(mail.inReplyTo !== undefined ? { 'In-Reply-To': mail.inReplyTo } : {}),
      ...(mail.references?.length ? { References: mail.references.join(' ') } : {}),
      ...listUnsubscribeHeaders(mail),
    };
    const res = await app.http.request({
      method: 'POST',
      url: RESEND_URL,
      // One key per email, so a retry after a lost answer never sends it twice: the sending job's
      // (the same on its every try, so a job run again after a crash doesn't either), else a new one.
      headers: {
        authorization: `Bearer ${fields.apiKey}`,
        'idempotency-key': mail.idempotencyKey ?? randomUUID(),
      },
      body: {
        from: fromHeader(fromFor(fields.from ?? '', mail.from), mail.fromName),
        to: [mail.to],
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        ...(mail.replyTo !== undefined ? { reply_to: mail.replyTo } : {}),
        ...(Object.keys(headers).length ? { headers } : {}),
      },
      retries: 2,
    });
    if (res.status >= 300) throw new Error(refusal(res.status, res.text));
    const id = (res.json() as { id?: unknown } | null)?.id;
    if (typeof id !== 'string' || !id) throw new Error('Resend answered without a message ID');
    return id;
  },
};

/** Resend as a service in Admin › Services; its test sends an email to the Owner who runs it. */
export const resendService: ServiceDef = {
  channel: 'email',
  label: 'admin.services.names.resend',
  fields: {
    from: { label: 'admin.services.fields.resend.from' },
    apiKey: { label: 'admin.services.fields.resend.apiKey', secret: true },
    webhookSecret: {
      label: 'admin.services.fields.resend.webhookSecret',
      secret: true,
      optional: true,
    },
  },
  async test(ctx, fields) {
    await resend.send(ctx.app, await testMail(ctx), fields);
    return { ok: true };
  },
};
