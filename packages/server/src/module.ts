import type { ActorKind, RouteDef, RouteOutput, RouteRequest } from '@buffcore/contracts';
import type { EntityManager, Migration, Seed } from '@buffcore/db';
import type { Catalog, T } from '@buffcore/i18n';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { z } from 'zod';
import type { ApprovalRun, Describe } from './actions.ts';
import type { App } from './app.ts';
import type { ExtensionDeclares } from './extension-manifest.ts';
import type { Hooks } from './hooks.ts';
import type { PageDefs } from './pages/types.ts';
import type { Contribution } from './registry.ts';
import type { ServiceDef } from './services.ts';

export {
  type DataPlace,
  defineExtension,
  type ExtensionDeclares,
  type ExtensionManifest,
} from './extension-manifest.ts';
export type { AuditEntry, ErrorReport, Hooks } from './hooks.ts';

/** What something is about: a package's noun and its ID (`{ type: 'booking', id }`). */
export interface Subject {
  type: string;
  id: string;
}

/**
 * Who is acting. People appear as IDs only. A kind a package adds (identity's `actorKinds`) is
 * closed: it carries no `accountIds`, `roles` or door, so it never passes a member's or an
 * operator's check, and reaches only routes that name it (`actors`).
 */
export interface Actor {
  kind: ActorKind;
  id: string;
  /** Operators: their roles. */
  roles?: readonly string[];
  /**
   * Members: the accounts they belong to with an account role, their own primary account first.
   * Never set for an added kind.
   */
  accountIds?: readonly string[];
  /** The account this member selected for this request, validated against `accountIds`. */
  actingAccountId?: string;
  /**
   * Members: the accounts they hold single rights in with no account role (an invitation to one
   * part). Only identity's rights checks read it, so every `accountIds` check refuses them there.
   */
  rightsOnlyAccountIds?: readonly string[];
  /** The account of an added kind or a system flow that acts for one account (`callerAccountId`). */
  accountId?: string;
  /** An intake credential: may call only this module's routes marked intake. Set by authentication. */
  intakeOf?: string;
  /**
   * An added kind's own data (or a preview's), owned by the package that authenticated it: read
   * it through that package, never directly.
   */
  claims?: Readonly<Record<string, unknown>>;
  locale?: string;
  /** An operator who hasn't turned on two-step sign-in yet: admin routes refuse them. */
  needsTwoFactor?: boolean;
  /** A preview (the embedded app in the admin): the draft set and the subject it shows. */
  preview?: { setId?: string; subject?: Subject };
  /** A machine door (v0.6): an API key (a `client` actor) or an MCP client acting as its operator. */
  via?: 'api-key' | 'mcp';
  /** The API key or OAuth client behind a machine door, named in the audit log. */
  credentialId?: string;
}

/** The request context: follows the work into services, jobs, logs and AI calls. */
export interface Ctx {
  requestId: string;
  actor: Actor | null;
  locale: string;
  t: T;
  em: EntityManager;
  log: FastifyBaseLogger;
  app: App;
  /** The account a server handoff is scoped to, when the source names one. */
  accountId?: string;
  /** The account named in this route's path, available to explicit audit entries. */
  pathAccountId?: string | undefined;
  /** The admin screen a request came from, for the audit log. */
  screen?: string;
  /**
   * Set when the work runs in a job on the worker: its name, and `key`, the same on every try of
   * this job. Give `key` to an outside service as its idempotency key (an email, a webhook), so
   * an effect outside the database happens once however often the job runs.
   */
  job?: { name: string; key: string };
  /** Set while a call a person approved runs, as who asked (the `rules` package's approvals). */
  approval?: ApprovalRun;
  /** The reference for an action running in a member or system flow. */
  readonly flow?: Readonly<{ flowId: string; runId: string; activationId: string; name: string }>;
  /**
   * Set while an extension's own handler or job runs: its key. `outbound(ctx)` lets it call only
   * the hosts its grant gives it.
   */
  extension?: string;
}

export type Handler<R extends RouteDef> = (
  req: RouteRequest<R>,
  ctx: Ctx,
) => Promise<RouteOutput<R>>;

export interface BoundRoute {
  route: RouteDef;
  handler: Handler<RouteDef>;
  describe?: Describe<RouteDef>;
  /** Context-dependent input checks, after access and before an action can be held. */
  check?: RouteCheck<RouteDef>;
  /** The handler's authorization check when its scope comes from the body or stored state. */
  checkScope?: (ctx: Ctx, accountId: string, part?: Subject) => Promise<unknown>;
  /** A `sensitive-read` route a screen refreshes: its successful call is audited once per key. */
  auditOnce?: AuditOnce<RouteDef>;
}

/**
 * Audit a refreshed `sensitive-read` once per person and state (IDENTITY_ACCESS.md): a successful
 * call whose person, route and `key` (from what was read, e.g. its ID and version) already have a
 * row within `seconds` (300 unless set) writes none. Denials, errors, calls through a door or a
 * credential, and explicit rows are kept. The key is stored hashed but not secret: build it from
 * IDs and versions only, never from field values.
 */
export interface AuditOnce<R extends RouteDef> {
  key: (result: RouteOutput<R>, req: RouteRequest<R>, ctx: Ctx) => string;
  seconds?: number;
}

type RouteCheck<R extends RouteDef> = (req: RouteRequest<R>, ctx: Ctx) => void | Promise<void>;

/** Bind a route to its handler and optional input check or action description. */
export function handle<R extends RouteDef>(
  route: R,
  handler: NoInfer<Handler<R>>,
  options?: Pick<BoundRoute, 'checkScope'> & {
    describe?: NoInfer<Describe<R>>;
    check?: NoInfer<RouteCheck<R>>;
    auditOnce?: NoInfer<AuditOnce<R>>;
  },
): BoundRoute {
  return { route, handler: handler as unknown as Handler<RouteDef>, ...(options as object) };
}

/** Event props are IDs, enums, numbers and booleans; never free text. */
export type EventPropType = 'id' | 'number' | 'boolean' | readonly string[];

/** An event a package declares: the type of what it is about (a noun) and its typed props. */
export interface EventDef {
  /** E.g. `note`: an event emitted about a subject of another type is refused. */
  subject?: string;
  props?: Readonly<Record<string, EventPropType>>;
}

/**
 * Work off the request path. Its writes through `ctx.em` commit with its done mark; when it
 * throws, they roll back and it runs again later, so it must be safe to run twice (`jobs.ts`).
 */
export interface JobDef {
  name: string;
  run: (payload: unknown, ctx: Ctx) => Promise<void>;
  /** A cron pattern, in UTC: the worker runs the job on it, as the system (`scheduleJobs`). */
  every?: string;
  /** A subscriber: it runs once for each `<event>` emitted, with the event as its payload. */
  on?: string;
  /** How many times it runs before it waits in the dead-letter list: 5 unless set. */
  tries?: number;
}

/**
 * An AI purpose: a named job with a class (what data it may get) and a kind. Its prompts live
 * here, in code, by version; which version, model and provider run it is a setting.
 */
export interface PurposeDef {
  key: string;
  class: string;
  kind: 'call' | 'agent';
  description?: string;
  /** System instructions by version, e.g. `{ v1: '…' }`. */
  instructions?: Readonly<Record<string, string>>;
  /** The user prompt built from the typed input; JSON of the input by default. */
  prompt?: (input: unknown, options: { locale: string }) => string;
  /** Structured output: validated against this schema. */
  output?: z.ZodType;
  /** A code check on the output; return a reason to reject it. */
  check?: (output: unknown) => string | undefined;
  /** What to return when AI is off, capped, failing or unavailable (e.g. authored lines). */
  fallback?: (input: unknown) => unknown;
  /** The model searches the web (its provider's own search); candidates without search are skipped. */
  research?: boolean;
}

/**
 * A content kind's code check: a reason the content fails, or nothing when it passes. It gets the
 * content as the kind's schema reads it, and the item's key and language (e.g. a length limit
 * per language).
 */
export type ContentCheck = (
  content: unknown,
  item: { kind: string; key: string; locale: string },
) => string | undefined;

/**
 * What a module adds to the app. Only fields that something reads (MODULES.md). `purposes`,
 * `switches` and `services` are read as contributions to their owners' registries
 * (`contributions.ts`); anything else a module adds to another package goes in `contributes`.
 */
export interface ModuleManifest {
  key: string;
  /** One paragraph for people and AI. */
  description: string;
  /**
   * The packages it needs, and the BuffCore releases it runs on: a range such as
   * `>=0.7.0 <0.8.0`, or a bare minimum (`0.5.0`).
   */
  requires?: { buffcore?: string; modules?: readonly string[] };
  entities?: readonly unknown[];
  migrations?: readonly Migration[];
  seeds?: Readonly<Record<string, Seed<App>>>;
  routes?: readonly BoundRoute[];
  /**
   * Public paths it answers with HTML, signed out: GET and HEAD only, never a cookie, never under
   * the API's, the admin's or the app's paths (`pages/`). Caddy and `ape dev` send them to the API.
   * A function of the app is resolved at start, for paths that follow the product's languages.
   */
  pages?: PageDefs;
  jobs?: readonly JobDef[];
  /** A long-lived service started and stopped with the worker. */
  worker?: (app: App) => { stop(): Promise<void> };
  /** Its events: `{ note_created: { subject: 'note', props: { titled: 'boolean' } } }`. */
  events?: Readonly<Record<string, EventDef>>;
  /** Event declarations derived once from this package's validated composition settings. */
  eventsFromSettings?: (settings: unknown) => Readonly<Record<string, EventDef>>;
  /**
   * What it adds to other packages' registries and hook points: `notificationKinds.add({ … })`,
   * with the handle its owner exports (`registry.ts`).
   */
  contributes?: readonly Contribution[];
  /**
   * What the product may set for it in code: values in the composition's `settings` under its
   * key, checked against this schema at start; read with `settingsOf(app, key)`.
   */
  settings?: z.ZodObject;
  purposes?: readonly PurposeDef[];
  /**
   * Kill switches this module declares, by key, besides its purposes' (each purpose has one), e.g.
   * `{ exports: { description: 'Data exports' } }`. Off stops that work, and its fallback answers.
   */
  switches?: Readonly<Record<string, { description: string }>>;
  /** Providers it can use, by key (e.g. `resend`), turned on in Admin › Services (v0.5). */
  services?: Readonly<Record<string, ServiceDef>>;
  /** Answers to the kernel's five hook points (`server.*`); a package's go in `contributes`. */
  hooks?: { [K in keyof Hooks]?: Hooks[K] };
  /** The module's strings: the English source in code, other languages from JSON. */
  catalog?: Catalog;
  /** Raw HTTP routes a module needs outside the route system (e.g. the sign-in library's endpoints). */
  plugin?: (fastify: FastifyInstance, app: App) => Promise<void>;
  /**
   * `'app'`: a product's module (or an extension), recorded in `app_migrations`; `'buffcore'`
   * (the default): BuffCore's own.
   */
  scope?: 'buffcore' | 'app';
  /**
   * Set by `defineExtension`. The app starts only when its key prefixes all it names and the
   * product grants what it declares (`composition-extensions.ts`).
   */
  extension?: ExtensionDeclares;
}

export function defineModule(manifest: ModuleManifest): ModuleManifest {
  return manifest;
}
