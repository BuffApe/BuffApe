import type { App } from './app.ts';
import type { FlowStopReason } from './flow-context.ts';
import type { OutgoingMail } from './mail.ts';
import type { Actor, Ctx } from './module.ts';

/**
 * The kernel's own hook points, called through `app.hooks` and answered in a manifest's `hooks`.
 * Every other hook point belongs to a package (`hookPoint` in `registry.ts`): privacy's, the
 * inbox's and the rest are their owners' handles, answered in `contributes`.
 */
export interface Hooks {
  /** Identify the caller from the request (the identity module); `reply` takes a renewed cookie. */
  'server.authenticate': (
    request: { headers: Record<string, string | string[] | undefined> },
    app: App,
    reply?: { header(name: string, value: string[]): unknown },
  ) => Promise<Actor | null>;
  /** Record an operator write, a sensitive read or an agent action (the audit module). */
  'server.audit': (ctx: Ctx, entry: AuditEntry) => Promise<void>;
  /** An unhandled error (the errors module). */
  'server.onError': (error: unknown, report: ErrorReport, app: App) => Promise<void>;
  /**
   * Send an email through the email service that's on (`notifications` answers): the provider's
   * message ID, or null when none is on, so `sendMail` keeps its outbox and files.
   */
  'server.sendMail': (app: App, mail: OutgoingMail) => Promise<string | null>;
  /**
   * Every minute on the API, on one of its instances (`every-minute.ts`): work that can't wait for
   * the worker (`notifications` watches the processes that run jobs). An answer catches its own
   * failures: one that throws is logged, and the answers after it wait for the next minute.
   */
  'server.everyMinute': (app: App) => Promise<void>;
}

export interface AuditEntry {
  action: string;
  objectType?: string;
  objectId?: string;
  result: 'ok' | 'denied' | 'error';
  detail?: Record<string, unknown>;
  /** The door and credential a call came through: `api-key:<key>`, `mcp:<client>` (`viaOf`). */
  via?: string;
  /** A stopped delegated step, keyed by the step within its run. */
  flowStop?: { reason: FlowStopReason; stepId: string };
}

export interface ErrorReport {
  source: 'api' | 'worker' | 'process' | 'admin' | 'web' | 'ios' | 'android';
  requestId?: string;
  actorId?: string;
  where?: string;
  release?: string;
  tags?: Record<string, string | number | boolean>;
  /** A client error already scrubbed and parsed (from `POST /v1/errors`). */
  client?: { type: string; message: string; stack?: string };
}
