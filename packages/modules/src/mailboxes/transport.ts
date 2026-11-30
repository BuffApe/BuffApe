import { AddressRefused, type ConnectTo, type Resolver, resolveGuarded } from '@buffcore/server';
import type { SendMailOptions, SMTPTransportOptions } from 'nodemailer';
import type { MailboxSecurity } from './entities.ts';
import type { ImapFactory } from './imap-client.ts';
import { isReason, type MailboxReason, MailboxRefused, refuse } from './refusal.ts';
import { sendSmtp, verifySmtp } from './smtp-verify.ts';

/**
 * The only door to a mail server (docs/plans/mailbox-connector.md): a host is checked by the
 * address guard and the transport is built from the checked IP, so a lookup never happens twice.
 */

/** The ports a mail connection may use, by side. Anything else is refused by the guard. */
export const IMAP_PORTS = [143, 993] as const;
export const SMTP_PORTS = [25, 465, 587] as const;

/** What a send or a login needs from the mail library; tests pass their own. */
export interface MailTransport {
  verify(): Promise<unknown>;
  sendMail(message: SendMailOptions): Promise<{ messageId?: string }>;
  close(): void;
}
export interface Deps {
  createTransport: (options: SMTPTransportOptions) => MailTransport;
  createImap?: ImapFactory;
  /** Looks a host up, once per side. Production: the system's; tests pass their own. */
  resolver?: Resolver;
}
export const productionDeps: Deps = {
  createTransport(options) {
    return {
      verify: () => verifySmtp(options),
      sendMail: (message) => sendSmtp(options, message),
      close() {}, // Each operation owns and awaits its socket.
    };
  },
};

/** Check a host a person typed: the checked IP and name to connect with, or a closed reason. */
export async function guardSide(
  deps: Pick<Deps, 'resolver'>,
  side: { host: string; port: number },
  ports: readonly number[],
): Promise<ConnectTo> {
  try {
    const { resolver } = deps;
    return await resolveGuarded(side.host, side.port, { ports, ...(resolver ? { resolver } : {}) });
  } catch (error) {
    if (!(error instanceof AddressRefused)) return refuse('unavailable');
    return refuse(
      error.reason === 'scheme' || error.reason === 'redirects' ? 'name' : error.reason,
    );
  }
}

const NODE_TLS =
  /^(?:ERR_TLS_|ERR_SSL_|CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_(?:GET|VERIFY)|HOSTNAME_MISMATCH)/;

/** What a mail library failure means, as a closed reason. Its text is never read. */
export function reasonOf(error: unknown): MailboxReason {
  if (error instanceof MailboxRefused) return error.reason;
  const { code, originalCode, responseCode } = (error ?? {}) as {
    code?: unknown;
    originalCode?: unknown;
    responseCode?: unknown;
  };
  if (code === 'EAUTH' || code === 'ENOAUTH' || code === 'EOAUTH2')
    return typeof responseCode === 'number' && responseCode >= 500 && responseCode < 600
      ? 'login'
      : 'unavailable';
  if (code === 'ETIMEDOUT') return 'timeout';
  if (code === 'ETLS' || code === 'EREQUIRETLS') return 'tls';
  for (const c of [code, originalCode]) if (typeof c === 'string' && NODE_TLS.test(c)) return 'tls';
  return code !== 'login' && isReason(code) ? code : 'unavailable';
}

/** The connection the library gets: the checked IP, the typed name only as the TLS name. */
export function transportOptions(
  to: ConnectTo,
  security: MailboxSecurity,
  login: { user: string; pass: string },
  domain: string,
): SMTPTransportOptions {
  if (security !== 'tls' && security !== 'starttls') return refuse('tls');
  const name = to.servername ? { servername: to.servername } : {};
  return {
    host: to.address,
    port: to.port,
    secure: security === 'tls',
    requireTLS: security === 'starttls',
    ignoreTLS: false,
    ...name,
    tls: { rejectUnauthorized: true, ...name },
    auth: login,
    name: domain,
    disableFileAccess: true,
    disableUrlAccess: true,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  };
}

/** Run one thing on one connection, and close the connection after it, whatever happens. */
export async function withTransport<T>(
  deps: Deps,
  options: SMTPTransportOptions,
  use: (transport: MailTransport) => Promise<T>,
): Promise<T> {
  const transport = deps.createTransport(options);
  try {
    return await use(transport);
  } finally {
    transport.close();
  }
}
