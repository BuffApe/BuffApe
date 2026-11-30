import { checkServerIdentity } from 'node:tls';
import type { ConnectTo } from '@buffcore/server';
import { ImapFlow, type ImapFlowOptions } from 'imapflow';
import parseImap from 'imapflow/lib/handler/imap-parser.js';
import type { MailboxSecurity } from './entities.ts';
import { type MailboxReason, MailboxRefused } from './refusal.ts';

export const COMMAND_MS = 20_000;
export const POLL_MS = 60_000;
export const BODY_CHUNK = 64 * 1024;
const LINE_BYTES = 8 * 1024;

export type ImapClient = Pick<
  ImapFlow,
  'connect' | 'close' | 'mailboxOpen' | 'capabilities' | 'fetch' | 'idle' | 'status' | 'on' | 'off'
> & {
  readonly loginProved: boolean;
  limitLiteral(bytes?: number): void;
  expectLiteral?(target?: BodyLiteral): void;
  oversizedUid?(): Promise<number | undefined> | undefined;
  guardWrites?(check?: () => void): void;
};
export type ImapFactory = (options: ImapFlowOptions) => ImapClient;

type BodyLiteral = { uid: number; offset: number; remaining: number };
type Tagged = { response: { command: string }; next(): void };

/** Keep the ImapFlow 2.10.2 internals that the wire tests exercise in one adapter. */
type ImapInternals = {
  exec(command: string, ...args: unknown[]): Promise<Tagged>;
  run(command: string, ...args: unknown[]): Promise<unknown>;
  write(chunk: unknown): unknown;
  authCapabilities: Map<string, boolean>;
  options: ImapFlowOptions;
  streamer: { maxLiteralSize: number; checkLiteralMarker(line: Buffer): boolean };
};
const base = ImapFlow.prototype as unknown as ImapInternals;
// A UID FETCH may have unsolicited rows. Only a response that identifies its UID before the
// literal proves which message is oversized. Ask for UID first and never buffer the literal.
const LITERAL_MARKER = / \{([0-9]+)\}\r\n$/;

async function proveLargeBody(prefix: string, target: BodyLiteral): Promise<number | undefined> {
  // Substitute an empty body for the rejected literal so no body bytes reach the parser.
  const reply = await parseImap(`${prefix} "")`, { maxResponseTokens: 4096 });
  const [verb, attributes] = reply.attributes ?? [];
  if (
    reply.tag !== '*' ||
    !/^[1-9][0-9]{0,9}$/.test(reply.command ?? '') ||
    verb?.value?.toString().toUpperCase() !== 'FETCH' ||
    !Array.isArray(attributes)
  )
    return;
  const section = attributes.at(-2);
  if (
    section?.value?.toString().toUpperCase() !== 'BODY' ||
    section.section?.length !== 0 ||
    section.partial?.length !== 1 ||
    section.partial[0] !== target.offset
  )
    return;
  const uids = attributes.flatMap((attribute, index) =>
    index % 2 === 0 && attribute?.value?.toString().toUpperCase() === 'UID'
      ? [attributes[index + 1]]
      : [],
  );
  const uid = uids[0]?.value;
  if (
    uids.length === 1 &&
    typeof uid === 'string' &&
    /^[0-9]{1,10}$/.test(uid) &&
    Number(uid) === target.uid
  )
    return target.uid;
}

class FolderClient extends ImapFlow {
  #expected?: BodyLiteral;
  #oversized?: Promise<number | undefined>;
  #beforeWrite?: () => void;
  #bodyOnWire = false;

  constructor(options: ImapFlowOptions) {
    super(options);
    const { streamer } = this as unknown as ImapInternals;
    const check = streamer.checkLiteralMarker.bind(streamer);
    streamer.checkLiteralMarker = (line) => {
      const target = this.#expected;
      if (target && this.#bodyOnWire) {
        const text = line.toString('latin1');
        const marker = LITERAL_MARKER.exec(text);
        if (marker && Number(marker[1]) > Math.max(target.remaining, streamer.maxLiteralSize))
          this.#oversized = proveLargeBody(text.slice(0, marker.index), target).catch(
            () => undefined,
          );
      }
      return check(line);
    };
  }

  get loginProved(): boolean {
    const { authCapabilities } = this as unknown as ImapInternals;
    return [...authCapabilities.values()].includes(true);
  }

  run(command: string, ...args: unknown[]): Promise<unknown> {
    if (command === 'NAMESPACE') return Promise.resolve(undefined);
    if (command === 'LIST') return Promise.resolve([]);
    return base.run.call(this, command, ...args);
  }

  exec(command: string, ...args: unknown[]): Promise<Tagged> {
    const result = base.exec.call(this, command, ...args);
    if (command !== 'UID FETCH' && command !== 'FETCH') return result;
    return result.then(
      (tagged) => {
        if (tagged.response.command.toUpperCase() === 'OK') return tagged;
        tagged.next();
        throw new MailboxRefused('unavailable');
      },
      () => {
        // In particular, do not give FETCH its internal throttle-retry code. Rows from an
        // unsuccessful command never belong in the result of a later attempt.
        throw new MailboxRefused('unavailable');
      },
    );
  }

  guardWrites(check?: () => void): void {
    this.#beforeWrite = check;
  }

  write(chunk: unknown): unknown {
    this.#beforeWrite?.();
    if (this.#expected) this.#bodyOnWire = true;
    return base.write.call(this, chunk);
  }

  expectLiteral(target?: BodyLiteral): void {
    this.#expected = target;
    this.#oversized = undefined;
    this.#bodyOnWire = false;
  }

  oversizedUid(): Promise<number | undefined> | undefined {
    return this.#oversized;
  }

  limitLiteral(bytes = LINE_BYTES): void {
    if (bytes === LINE_BYTES) this.#expected = undefined;
    (this as unknown as ImapInternals).streamer.maxLiteralSize = bytes;
  }

  override async connect(): Promise<void> {
    try {
      await super.connect();
    } finally {
      delete (this as unknown as ImapInternals).options.auth;
    }
  }
}

export const createImap: ImapFactory = (options) => new FolderClient(options);

export function imapOptions(
  to: ConnectTo,
  security: MailboxSecurity,
  auth: { user: string; pass: string },
): ImapFlowOptions {
  if (security !== 'tls' && security !== 'starttls') throw new MailboxRefused('tls');
  const name = to.servername ? { servername: to.servername } : {};
  return {
    host: to.address,
    port: to.port,
    ...name,
    secure: security === 'tls',
    doSTARTTLS: security === 'starttls',
    tls: {
      ...name,
      rejectUnauthorized: true,
      checkServerIdentity: (_host, cert) => checkServerIdentity(to.servername ?? to.address, cert),
    },
    auth,
    logger: false,
    logRaw: false,
    disableAutoIdle: true,
    disableAutoEnable: true,
    disableCompression: true,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: POLL_MS + COMMAND_MS,
    maxLineLength: LINE_BYTES,
    maxLiteralSize: LINE_BYTES,
    maxResponseSize: BODY_CHUNK + LINE_BYTES,
    maxResponseTokens: 4096,
  };
}

const TLS_CODE =
  /^(?:ERR_TLS_CERT_|CERT_|DEPTH_ZERO_SELF_SIGNED_CERT$|SELF_SIGNED_CERT_IN_CHAIN$|UNABLE_TO_(?:GET_ISSUER_CERT|VERIFY_LEAF_SIGNATURE))/;

/** Distinguish a certificate error from a temporary failure to negotiate TLS. */
export class ImapCertificateRefused extends MailboxRefused {
  constructor() {
    super('tls');
  }
}

export function imapError(error: unknown): MailboxRefused {
  if (error instanceof MailboxRefused) return error;
  const { code, tlsFailed, authenticationFailed, responseStatus, serverResponseCode } = (error ??
    {}) as Record<string, unknown>;
  if (typeof code === 'string' && TLS_CODE.test(code)) return new ImapCertificateRefused();
  return new MailboxRefused(
    imapReason(code, tlsFailed, authenticationFailed, responseStatus, serverResponseCode),
  );
}

function imapReason(
  code: unknown,
  tlsFailed: unknown,
  authenticationFailed: unknown,
  responseStatus: unknown,
  serverResponseCode: unknown,
): MailboxReason {
  if (
    authenticationFailed === true &&
    responseStatus === 'NO' &&
    (serverResponseCode === 'AUTHENTICATIONFAILED' || serverResponseCode === 'AUTHORIZATIONFAILED')
  )
    return 'login';
  if (
    code === 'CONNECT_TIMEOUT' ||
    code === 'ETIMEOUT' ||
    code === 'ETIMEDOUT' ||
    code === 'GREETING_TIMEOUT'
  )
    return 'timeout';
  // ImapFlow may return this flag when the peer refused STARTTLS or closed before replying.
  if (tlsFailed === true && code === undefined && responseStatus === undefined) return 'tls';
  return 'unavailable';
}
