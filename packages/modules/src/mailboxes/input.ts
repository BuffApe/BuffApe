import { ACCOUNT_ID, BARE_ADDRESS } from '@buffcore/server';
import { MAILBOX_SECURITY, type MailboxSecurity } from './entities.ts';
import { refuse } from './refusal.ts';

/** What `connectMailbox` takes. A side is `{ host, port, security }`; the IMAP side adds `folder`. */
export interface SideInput {
  host: string;
  port: number;
  security: MailboxSecurity;
}
export interface ConnectInput {
  /** The owning account; null for the operator's own. */
  account: string | null;
  /** The mailbox's own address. */
  address: string;
  username: string;
  password: string;
  smtp?: SideInput;
  imap?: SideInput & { folder?: string };
}
export interface Parsed {
  account: string | null;
  address: string;
  username: string;
  password: string;
  smtp: SideInput | null;
  imap: (SideInput & { folder: string }) | null;
}

const CONTROL = /\p{Cc}/u;
const isText = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.length >= 1 && v.length <= max;

function readSide(value: unknown): SideInput | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object') return refuse('name');
  const { host, port, security } = value as Record<string, unknown>;
  // The host's spelling and the port are the guard's to judge; the security is ours.
  if (!(MAILBOX_SECURITY as readonly unknown[]).includes(security)) return refuse('tls');
  return { host: host as string, port: port as number, security: security as MailboxSecurity };
}

/** Read what an extension passed; anything out of shape is refused with a closed reason. */
export function readInput(raw: unknown): Parsed {
  const input = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const account = input.account ?? null;
  if (account !== null && !(typeof account === 'string' && ACCOUNT_ID.test(account)))
    return refuse('name');
  const { address, username, password } = input;
  if (!isText(address, 254) || !BARE_ADDRESS.test(address)) return refuse('name');
  if (!isText(username, 255) || CONTROL.test(username)) return refuse('name');
  if (!isText(password, 1024) || CONTROL.test(password)) return refuse('login');
  const smtp = readSide(input.smtp);
  const rawImap = input.imap;
  const imapSide = readSide(rawImap);
  if (!smtp && !imapSide) return refuse('name');
  const folder = (rawImap as { folder?: unknown } | undefined)?.folder ?? 'INBOX';
  if (imapSide && (!isText(folder, 200) || CONTROL.test(folder))) return refuse('name');
  return {
    account: account as string | null,
    address: address.toLowerCase(),
    username,
    password,
    smtp,
    imap: imapSide && { ...imapSide, folder: folder as string },
  };
}
