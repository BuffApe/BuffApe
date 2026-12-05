/**
 * `buffcore.config.ts`: what a product uses. The core is always on; everything else is a
 * feature the product turns on (FEATURES.md).
 */
import { z } from 'zod';
import { type AgentLimits, agentProblems } from './agents.ts';
import type { Hardening } from './debug-options.ts';
import { type ExtensionGrant, grantProblems } from './extension-grants.ts';
import { type ProductProcess, processProblems } from './processes.ts';
import { type ServerConfig, serverProblems } from './server.ts';

export type { ExtensionGrant } from './extension-grants.ts';

export const PLATFORMS = ['web', 'ios', 'android'] as const;
export type Platform = (typeof PLATFORMS)[number];

/** The feature catalog: what each needs, and the BuffCore release that brings it. */
export const FEATURES = {
  profiles: { requires: [], since: '0.2' },
  devices: { requires: ['profiles'], since: '0.5' },
  consent: { requires: [], since: '0.5' },
  safety: { requires: [], since: '0.6' },
  ai: { requires: [], since: '0.1' },
  generation: { requires: ['ai'], since: '0.4' },
  realtime: { requires: [], since: '0.3' },
  push: { requires: [], since: '0.5' },
  'in-app-notifications': { requires: [], since: '0.5' },
  'lifecycle-messages': { requires: [], since: '0.7' },
  uploads: { requires: [], since: '0.5' },
  automation: { requires: ['ai'], since: '0.6' },
  assistant: { requires: ['ai', 'automation'], since: '0.8' },
  analytics: { requires: [], since: '0.6' },
  billing: { requires: [], since: '0.7' },
  support: { requires: [], since: '0.7' },
  site: { requires: [], since: '0.8' },
  help: { requires: [], since: '0.8' },
  'api-keys': { requires: [], since: '0.6' },
  'mcp-server': { requires: [], since: '0.6' },
  'ai-gateway': { requires: ['ai', 'api-keys'], since: '0.6' },
  webhooks: { requires: ['api-keys'], since: '0.7' },
  'connected-apps': { requires: ['api-keys'], since: '0.7' },
  // Keys an account holds for the machines of one of its parts (`connect`).
  'machine-keys': { requires: [], since: '0.7' },
  // Connected mailboxes read through notifications' inbound hook.
  mailboxes: { requires: ['notifications'], since: '0.8' },
  // Members connect their own AI clients and keys, one account each (`connect`).
  'user-door': { requires: ['mcp-server', 'api-keys', 'in-app-notifications'], since: '0.7' },
} as const satisfies Record<string, { requires: readonly string[]; since: string }>;

export type Feature = keyof typeof FEATURES;

/** Ways members sign in with their email. Apple and Google are the Owner's, in Admin › Services (E2). */
export const SIGN_IN_METHODS = ['password', 'email-code'] as const;
export type SignInMethod = (typeof SIGN_IN_METHODS)[number];

/**
 * How long a session lasts: until the person signs out (renewed while it's used), or a fixed
 * time from sign-in.
 */
export type SessionLength = 'until-sign-out' | { hours: number } | { days: number };

/**
 * A new password found in known leaks: `refuse` it (the screen says so as it's typed, and the
 * server refuses it), `warn` (the screen says so; it's taken), or `off` (no check at all).
 */
export const LEAKED_PASSWORDS = ['refuse', 'warn', 'off'] as const;
export type LeakedPasswords = (typeof LEAKED_PASSWORDS)[number];

/** Operators' passkeys in the console: beside the password, or in its place (`SignInConfig`). */
export const OPERATOR_PASSKEYS = ['offer', 'require'] as const;
export type OperatorPasskeys = (typeof OPERATOR_PASSKEYS)[number];

export interface SignInConfig {
  /** Default `['password']`. `email-code`: a 6-digit code by email, instead of the password. */
  methods?: readonly SignInMethod[];
  /** Default: members stay signed in until they sign out; operators for 12 hours. */
  sessions?: { members?: SessionLength; operators?: SessionLength };
  /** Default `'refuse'`. For members and operators alike, on sign-up, a reset and a change. */
  leakedPasswords?: LeakedPasswords;
  /** Operators' own sign-in. */
  operators?: {
    /**
     * Passkeys in the console. `offer` (the default): beside the password. `require`: the passkey
     * only, once an operator has one; one with none signs in with password and two-step sign-in,
     * then adds one before the console opens.
     */
    passkeys?: OperatorPasskeys;
  };
}

export interface ProductConfig {
  /** The product's name, e.g. 'acme'. */
  name: string;
  /** The pinned BuffCore version, e.g. '0.1.0'. */
  buffcore: string;
  platforms: readonly Platform[];
  /** BCP 47 tags; the first is the default. A right-to-left locale turns right-to-left on. */
  locales: readonly string[];
  features: readonly Feature[];
  /** Proxy IP addresses or CIDRs whose forwarded client address is trusted, plus loopback. */
  trustedProxies?: readonly string[];
  /** How people sign in and how long they stay signed in. */
  signIn?: SignInConfig;
  /** What runs beside the API: Node processes (a worker) and containers (`processes.ts`). */
  processes?: readonly ProductProcess[];
  /** Debugging and dump options refused at start, and core dumps on a server (`debug-options.ts`). */
  hardening?: Hardening;
  /** What machines (API keys, MCP clients) and agents may receive (CONNECT.md). */
  connect?: ConnectConfig;
  /**
   * The extensions it composes, by key, and what each may do: written by `ape add` after showing
   * it (EXTENSIONS.md). The app refuses to start when one declares more than this.
   */
  extensions?: Readonly<Record<string, ExtensionGrant>>;
  /**
   * The signed catalog outside extensions come from (EXTENSIONS.md, "The catalog"): `ape add`
   * installs only from it and `ape deploy` checks every installed one against it. Unset, the
   * distribution's; until that exists, a product names one here. Never an environment variable.
   */
  catalog?: { url: string; key: string }; // key: `ed25519:` + the 32-byte public key, base64url
  /** The limits for coding agents: what they may not read, what a person approves at merge (`agents.ts`). */
  agents?: AgentLimits;
  /** How the prototype shows its scenes (PROTOTYPE.md). */
  prototype?: PrototypeConfig;
  /** What the server image holds beyond BuffCore's own: Debian system packages (`server.ts`). */
  server?: ServerConfig;
}

export interface PrototypeConfig {
  /**
   * The desktop scene frame in CSS pixels: what `ape prototype snapshot` shoots a `desktop` scene
   * at, so the compare and the critique see it too. Default 1440 by 900.
   */
  frame?: { width: number; height: number };
}

/** A frame from 320 by 320 to 3840 by 2400 whole pixels. */
function prototypeProblems(prototype: PrototypeConfig | undefined): string[] {
  const frame = prototype?.frame;
  if (!frame) return [];
  const fits = (value: unknown, max: number) =>
    Number.isInteger(value) && (value as number) >= 320 && (value as number) <= max;
  return fits(frame.width, 3840) && fits(frame.height, 2400)
    ? []
    : ['prototype.frame needs a whole width from 320 to 3840 and a height from 320 to 2400'];
}

export interface ConnectConfig {
  /**
   * The sensitive kinds that may leave through machine doors (e.g. `contact`). None by default: a
   * route that `carries` a kind not listed here stays closed to machines and agents.
   */
  allowOut: readonly string[];
}

function proxyProblems(value: unknown): string[] {
  if (value === undefined) return [];
  if (value === true) return ['trustedProxies: true trusts everyone; name IP addresses or CIDRs'];
  if (!Array.isArray(value)) return ['trustedProxies: must be a list of IP addresses or CIDRs'];
  return Array.from(value).flatMap((entry, index) => {
    const at = `trustedProxies[${index}]`;
    if (typeof entry !== 'string') return [`${at}: must be an IP address or CIDR`];
    const label = `${at} (${entry})`;
    const [ip = '', prefix, ...extra] = entry.split('/');
    // IPv6 may end in dotted IPv4; validate that tail before checking its IPv6 shape.
    const embedded = ip.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
    const v6 = embedded && z.regexes.ipv4.test(embedded[2] ?? '') ? `${embedded[1]}0:0` : ip;
    const bits = z.regexes.ipv4.test(ip) ? 32 : z.regexes.ipv6.test(v6) ? 128 : 0;
    if (!bits || extra.length) return [`${label}: must be an IPv4 or IPv6 address or CIDR`];
    if (prefix === undefined) return [];
    if (!/^\d+$/.test(prefix) || Number(prefix) > bits)
      return [`${label}: CIDR prefix must be between 1 and ${bits}`];
    if (Number(prefix) === 0) return [`${label}: prefix 0 trusts everyone`];
    const family = bits === 32 ? 'IPv4' : 'IPv6';
    const minimum = bits === 32 ? 8 : 32;
    if (Number(prefix) < minimum)
      return [`${label}: ${family} CIDR prefix must be at least /${minimum}`];
    // A mapped ::ffff:a.b.c.d/(96+k) is an IPv4 /k: hold it to the IPv4 minimum (/8 is /104).
    const mapped =
      bits === 128 &&
      Number(prefix) >= 96 &&
      new URL(`http://[${ip}]/`).hostname.startsWith('[::ffff:');
    if (mapped && Number(prefix) === 96) return [`${label}: mapped /96 trusts every IPv4 address`];
    if (mapped && Number(prefix) < 104)
      return [`${label}: a mapped IPv4 range must be at least /104 (IPv4 /8)`];
    return [];
  });
}

/** An Ed25519 public key as a catalog names it: `ed25519:` and its 32 bytes, base64url. */
export const CATALOG_KEY = /^ed25519:[A-Za-z0-9_-]{43}$/;

function catalogProblems(catalog: ProductConfig['catalog']): string[] {
  if (!catalog) return [];
  const problems: string[] = [];
  if (typeof catalog.url !== 'string' || !/^https:\/\/[^\s/]+/.test(catalog.url))
    problems.push("catalog.url is the catalog's https:// address");
  if (typeof catalog.key !== 'string' || !CATALOG_KEY.test(catalog.key))
    problems.push("catalog.key is its signing key's public half: 'ed25519:' and 43 characters");
  return problems;
}

/** The sign-in settings, with BuffCore's defaults filled in. */
export function signInSettings(config: Pick<ProductConfig, 'signIn'>) {
  return {
    methods: config.signIn?.methods ?? (['password'] as const),
    sessions: {
      members: config.signIn?.sessions?.members ?? 'until-sign-out',
      operators: config.signIn?.sessions?.operators ?? { hours: 12 },
    } satisfies Record<'members' | 'operators', SessionLength>,
    leakedPasswords: config.signIn?.leakedPasswords ?? 'refuse',
    operators: { passkeys: config.signIn?.operators?.passkeys ?? ('offer' as OperatorPasskeys) },
  };
}

/** A session length in hours; `null` for "until sign-out". */
export function sessionHours(length: SessionLength): number | null {
  if (length === 'until-sign-out') return null;
  return 'days' in length ? length.days * 24 : length.hours;
}

export class ProductConfigError extends Error {
  override name = 'ProductConfigError';
}

const minor = (version: string) => {
  const [major = '0', min = '0'] = version.split('.');
  return Number(major) * 1000 + Number(min);
};

/** Check what's turned on: known features, their requirements, and that this release has them. */
export function defineProduct(config: ProductConfig): ProductConfig {
  const problems: string[] = [];
  if (config.locales.length === 0) problems.push('list at least one locale');
  if (!config.platforms.includes('web'))
    problems.push('list "web": the admin console and the web app need it');
  for (const feature of config.features) {
    const entry = FEATURES[feature];
    if (!entry) {
      problems.push(`unknown feature "${feature}"`);
      continue;
    }
    if (minor(entry.since) > minor(config.buffcore)) {
      problems.push(
        `"${feature}" arrives in BuffCore ${entry.since}; this product pins ${config.buffcore}`,
      );
    }
    for (const needed of entry.requires) {
      // Notifications is a core module, present without a feature flag.
      if (needed !== 'notifications' && !config.features.includes(needed))
        problems.push(`"${feature}" needs "${needed}"`);
    }
  }
  const signIn = signInSettings(config);
  for (const method of signIn.methods) {
    if (!SIGN_IN_METHODS.includes(method)) problems.push(`unknown sign-in method "${method}"`);
  }
  if (!LEAKED_PASSWORDS.includes(signIn.leakedPasswords)) {
    problems.push(
      `unknown signIn.leakedPasswords "${signIn.leakedPasswords}": refuse, warn or off`,
    );
  }
  if (!OPERATOR_PASSKEYS.includes(signIn.operators.passkeys)) {
    problems.push(
      `unknown signIn.operators.passkeys "${signIn.operators.passkeys}": offer or require`,
    );
  }
  if (!signIn.methods.includes('password')) {
    problems.push('sign-in methods need "password" until passwordless accounts arrive (v0.7)');
  }
  for (const [kind, length] of Object.entries(signIn.sessions)) {
    const hours = sessionHours(length);
    if (hours !== null && !(hours > 0)) problems.push(`${kind} sessions need a length above zero`);
  }
  problems.push(...processProblems(config.processes ?? []));
  for (const [key, value] of Object.entries(config.hardening ?? {}))
    if (typeof value !== 'boolean') problems.push(`hardening.${key} is true or false`);
  problems.push(...grantProblems(config.extensions ?? {}));
  problems.push(...catalogProblems(config.catalog));
  problems.push(...proxyProblems(config.trustedProxies));
  if (config.agents) problems.push(...agentProblems(config.agents));
  problems.push(...prototypeProblems(config.prototype));
  problems.push(...serverProblems(config.server));
  if (problems.length > 0) {
    throw new ProductConfigError(
      `buffcore.config.ts:\n${problems.map((p) => `  ${p}`).join('\n')}`,
    );
  }
  return config;
}

export function isEnabled(config: ProductConfig, feature: Feature): boolean {
  return config.features.includes(feature);
}
