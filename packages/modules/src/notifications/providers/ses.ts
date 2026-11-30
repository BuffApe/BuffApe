import {
  type App,
  domainOfAddress,
  fromAddress,
  fromFor,
  listUnsubscribeHeaders,
  type OutgoingMail,
  type ServiceDef,
  type ServiceFields,
} from '@buffcore/server';
import { type EmailProvider, testMail } from '../email.ts';
import { TOPIC_ARN } from '../sns-verify.ts';
import { call, jsonOf, SES_REGION } from './ses-call.ts';
import { SesCallError } from './ses-errors.ts';
import { sesFromHeader } from './ses-from.ts';
import { ensureTenant, forgetTenant, tenantName } from './ses-tenant.ts';

/**
 * Amazon SES (API v2), called through BuffCore's own outbound helper and signed here (SigV4, no
 * SDK). The decisions behind it: docs/plans/ses-email.md.
 */
export { SES_REGION };

const KEY_ID = /^[A-Za-z0-9]{16,128}$/;
const CONFIG_SET = /^[\w-]{1,64}$/;

const REFUSED = 'notifications.ses.refused';
const SEND_MAX = 64 * 1024;
const LIST_MAX = 1024 * 1024;
const PAGE_SIZE = 1000;
const MAX_PAGES = 5;
/** How long a read list of verified domains is kept. */
export const DOMAINS_CACHE_MS = 60_000;

/** Why these fields can't send here, naming the field and never a value (a translation key). */
function refuse(fields: ServiceFields): string | undefined {
  const text = (name: string) => (typeof fields[name] === 'string' ? fields[name] : '');
  if (!SES_REGION.test(text('region'))) return `${REFUSED}.region`;
  if (!KEY_ID.test(text('accessKeyId'))) return `${REFUSED}.accessKeyId`;
  if (text('configurationSet') && !CONFIG_SET.test(text('configurationSet'))) {
    return `${REFUSED}.configurationSet`;
  }
  // the SNS topic that posts SES's events to /v1/webhooks/ses: optional, and shaped as an ARN
  if (text('topicArn') && !TOPIC_ARN.test(text('topicArn'))) return `${REFUSED}.topicArn`;
  const from = text('from');
  if (!/^[^\s<>@",;]+@[^\s<>@",;]+$/.test(fromAddress(from))) return `${REFUSED}.from`;
  // the service's own name goes into the header as it is: a quoted name (the one way to write a
  // comma), or a plain one with no quote, bracket, special character or control character
  const NAME = /^(?:"[^"<>\\\p{Cc}]*"|[^"<>\\\p{Cc},;:@()[\]]*) ?<[^<>]*>$/u;
  if (from.includes('<') && !NAME.test(from.trim())) {
    return `${REFUSED}.from`;
  }
  return undefined;
}

const cache = new WeakMap<
  object,
  Map<string, { at: number; domains: Promise<ReadonlySet<string>> }>
>();

/** Reads every page of the identities list (bounded) and keeps the verified domains. */
async function readDomains(
  app: Pick<App, 'http'>,
  fields: ServiceFields,
): Promise<ReadonlySet<string>> {
  const domains = new Set<string>();
  let token: string | undefined;
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      const query = [token ? `NextToken=${encodeURIComponent(token)}` : '', `PageSize=${PAGE_SIZE}`]
        .filter(Boolean)
        .join('&');
      const res = await call(app, fields, {
        method: 'GET',
        path: '/v2/email/identities',
        query,
        max: LIST_MAX,
      });
      const body = jsonOf<{ EmailIdentities?: unknown; NextToken?: unknown }>(res);
      for (const item of Array.isArray(body.EmailIdentities) ? body.EmailIdentities : []) {
        const { IdentityType, IdentityName, VerificationStatus, SendingEnabled } = (item ??
          {}) as Record<string, unknown>;
        if (
          IdentityType === 'DOMAIN' &&
          VerificationStatus === 'SUCCESS' &&
          SendingEnabled !== false &&
          typeof IdentityName === 'string'
        ) {
          domains.add(IdentityName.toLowerCase());
        }
      }
      token = typeof body.NextToken === 'string' && body.NextToken ? body.NextToken : undefined;
      if (!token) break;
    }
  } catch (error) {
    // Every message thrown above is one of our fixed sentences (class, status, request ID).
    throw new Error(
      `The verified domains at Amazon SES could not be read, so the email was not sent: ${error instanceof Error ? error.message : 'unknown'}`,
    );
  }
  return domains;
}

/**
 * Domains SES lists as verified for sending (lower-case), kept a minute. Callers at the same time
 * share one read; a failed read is forgotten at once.
 */
export function verifiedDomains(
  app: Pick<App, 'http'>,
  fields: ServiceFields,
): Promise<ReadonlySet<string>> {
  const key = `${fields.region}|${fields.accessKeyId}`;
  const mine = cache.get(app) ?? new Map();
  cache.set(app, mine);
  const hit = mine.get(key);
  if (hit && Date.now() - hit.at < DOMAINS_CACHE_MS) return hit.domains;
  const entry = { at: Date.now(), domains: readDomains(app, fields) };
  mine.set(key, entry);
  entry.domains.catch(() => {
    if (mine.get(key) === entry) mine.delete(key);
  });
  return entry.domains;
}

/**
 * The sender: the service's own from, the mail's address on the service's own domain, or its
 * address on a domain SES lists as verified. The list is read only for another domain.
 */
async function senderOf(
  app: Pick<App, 'http'>,
  mail: OutgoingMail,
  fields: ServiceFields,
): Promise<string> {
  const service = fields.from ?? '';
  const own = new Set([domainOfAddress(fromAddress(service))]);
  if (mail.from === undefined || own.has(domainOfAddress(mail.from))) {
    return fromFor(service, mail.from, own);
  }
  return fromFor(service, mail.from, new Set([...(await verifiedDomains(app, fields)), ...own]));
}

/** The account's tenant, made at SES first; a refusal means the mail is not sent. */
async function tenantFor(
  app: Pick<App, 'http'>,
  fields: ServiceFields,
  account: string,
): Promise<string> {
  const name = tenantName(account);
  try {
    await ensureTenant(app, fields, account);
  } catch (error) {
    throw new Error(
      `The sending tenant for this account could not be set up at Amazon SES, so the email was not sent: ${error instanceof Error ? error.message : 'unknown'}`,
    );
  }
  return name;
}

export const ses: EmailProvider = {
  async send(app: Pick<App, 'http'>, mail: OutgoingMail, fields) {
    const unsubscribe = listUnsubscribeHeaders(mail);
    const from = sesFromHeader(await senderOf(app, mail, fields), mail.fromName);
    const tenant =
      mail.account === undefined ? undefined : await tenantFor(app, fields, mail.account);
    const headers = [
      ...(mail.inReplyTo !== undefined ? [{ Name: 'In-Reply-To', Value: mail.inReplyTo }] : []),
      ...(mail.references?.length
        ? [{ Name: 'References', Value: mail.references.join(' ') }]
        : []),
      ...Object.entries(unsubscribe ?? {}).map(([Name, Value]) => ({ Name, Value })),
    ];
    const part = (Data: string) => ({ Data, Charset: 'UTF-8' });
    let res: Awaited<ReturnType<typeof call>>;
    try {
      res = await call(app, fields, {
        method: 'POST',
        path: '/v2/email/outbound-emails',
        max: SEND_MAX,
        recipient: mail.to,
        body: {
          FromEmailAddress: from,
          Destination: { ToAddresses: [mail.to] },
          ...(mail.replyTo !== undefined ? { ReplyToAddresses: [mail.replyTo] } : {}),
          Content: {
            Simple: {
              Subject: part(mail.subject),
              Body: { Html: part(mail.html), Text: part(mail.text) },
              ...(headers.length ? { Headers: headers } : {}),
            },
          },
          ...(fields.configurationSet ? { ConfigurationSetName: fields.configurationSet } : {}),
          // the account's tenant, and its ID on the mail so a bounce or complaint names it
          ...(tenant === undefined || mail.account === undefined
            ? {}
            : {
                TenantName: tenant,
                EmailTags: [{ Name: 'bc-account', Value: mail.account }],
              }),
        },
      });
    } catch (error) {
      // SES no longer has the tenant: make it again on the next send (this mail is not retried)
      if (mail.account !== undefined && error instanceof SesCallError && error.status === 404) {
        forgetTenant(app, fields, mail.account);
      }
      throw error;
    }
    let id: unknown;
    try {
      id = res.json<{ MessageId?: unknown } | null>()?.MessageId;
    } catch {
      // answered with something that is not JSON
    }
    if (typeof id !== 'string' || !id) throw new Error('Amazon SES answered without a message ID');
    return id;
  },
};

const field = (name: string) => `admin.services.fields.ses.${name}`;

/** Amazon SES as a service in Admin › Services; its test sends an email to the Owner who runs it. */
export const sesService: ServiceDef = {
  channel: 'email',
  label: 'admin.services.names.ses',
  note: 'admin.services.notes.ses',
  fields: {
    region: { label: field('region') },
    accessKeyId: { label: field('accessKeyId') },
    secretAccessKey: { label: field('secretAccessKey'), secret: true },
    configurationSet: { label: field('configurationSet'), optional: true },
    from: { label: field('from') },
    topicArn: { label: field('topicArn'), optional: true },
  },
  refuse,
  async test(ctx, fields) {
    await ses.send(ctx.app, await testMail(ctx), fields);
    return { ok: true };
  },
};
