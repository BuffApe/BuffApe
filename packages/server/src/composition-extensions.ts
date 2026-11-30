import { type ExtensionGrant, type ProductConfig, uploadKindsFit } from '@buffcore/config';
import { checkDeclaredMigrations, marksFor } from '@buffcore/db';
import { tableOf } from './composition-names.ts';
import { fieldContributions } from './contributions.ts';
import { actionProblem, extensionLabel } from './extension-offers.ts';
import type { EventDef, ModuleManifest } from './module.ts';

// An extension is written apart from the products that compose it (the kernel contract, §7 and
// §9; EXTENSIONS.md): its key starts everything it names, it answers privacy's export and delete
// when it keeps rows, it uses no raw HTTP and no kernel hook point, and it declares no more than
// the product grants it. Checked once, at start, naming the package and what to do.

/** An extension as composed: its package, and what it declared (within its grant). */
export interface GrantedExtension {
  package: string;
  reads: readonly string[];
  /** The only hosts `outbound(ctx)` lets it call. */
  hosts: readonly string[];
  /** The account upload kinds declared by the extension and covered by its grant. */
  readonly uploads?: readonly string[];
  /** Added by a cloud from outside the repository (`.ape/added.json`), not by `ape add`. */
  added: boolean;
}

const KEY = /^[a-z][a-z0-9]*$/;
const PRIVACY = ['privacy.onExportAccount', 'privacy.onDeleteAccount'];

// The grants of packages a cloud added (`added.ts`), by the manifest it loaded.
const addedGrants = new WeakMap<ModuleManifest, ExtensionGrant>();

/** Keep the grant an added package came with (its entry in `.ape/added.json`). */
export function grantAdded(manifest: ModuleManifest, grant: ExtensionGrant): ModuleManifest {
  addedGrants.set(manifest, grant);
  return manifest;
}

/** Name a migration clash before the usual duplicate key check can hide the package names. */
export function checkExtensionMigrations(
  modules: readonly ModuleManifest[],
  product: Pick<ProductConfig, 'extensions'> | undefined,
): void {
  checkDeclaredMigrations(
    modules.flatMap((m) => {
      if (!m.extension || !m.migrations?.length) return [];
      const grant = addedGrants.get(m) ?? product?.extensions?.[m.key];
      return grant
        ? [
            {
              module: m.key,
              scope: m.scope ?? 'buffcore',
              package: grant.package,
              migrations: m.migrations,
            },
          ]
        : [];
    }),
  );
}

/** A name an extension may give: its key, or one that starts `<key>.` or `<key>_`. */
const prefixed = (key: string, name: string) =>
  name === key || name.startsWith(`${key}.`) || name.startsWith(`${key}_`);

const routed = (key: string, path: string) =>
  [`/v1/ext/${key}`, `/v1/admin/ext/${key}`].some((p) => path === p || path.startsWith(`${p}/`));

const some = (names: readonly string[]) =>
  names.length > 3
    ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
    : names.join(', ');

/** What it names without its key: tables, events, jobs, routes, strings, registry entries. */
function unprefixed(
  m: ModuleManifest,
  events: Readonly<Record<string, EventDef>>,
  problems: string[],
): void {
  const { key } = m;
  for (const entity of m.entities ?? []) {
    const table = tableOf(entity);
    if (!table.startsWith(`${key}_`)) problems.push(`table "${table}" must start with "${key}_"`);
  }
  const named = [
    ...Object.keys(events).map((name) => ['event', name] as const),
    ...(m.jobs ?? []).map((job) => ['job', job.name] as const),
  ];
  for (const [what, name] of named) {
    if (!prefixed(key, name)) problems.push(`${what} "${name}" must start with "${key}."`);
  }
  for (const { route } of m.routes ?? []) {
    if (!routed(key, route.path))
      problems.push(
        `route ${route.method} ${route.path} must be under /v1/ext/${key}/ (the console's under /v1/admin/ext/${key}/)`,
      );
  }
  const strings = [
    ...new Set(Object.values(m.catalog ?? {}).flatMap((messages) => Object.keys(messages))),
  ].filter((name) => !name.startsWith(`${key}.`));
  if (strings.length) problems.push(`strings ${some(strings)} must start with "${key}."`);
  for (const c of [...fieldContributions(m), ...(m.contributes ?? [])]) {
    const keys = 'entries' in c ? Object.keys(c.entries).filter((k) => !prefixed(key, k)) : [];
    if (keys.length) problems.push(`${some(keys)} in "${c.to}" must start with "${key}."`);
  }
}

const hookProblem = (hooks: readonly string[]) =>
  `it answers ${hooks.join(', ')}, which extensions may not (they decide who someone is or see every request)`;

/** Raw HTTP, the kernel's hook points, privacy unanswered, and kinds it holds undeclared. */
function unsafe(m: ModuleManifest, problems: string[]): void {
  try {
    if (m.plugin) problems.push("raw HTTP (plugin) is for BuffCore's own packages: use routes");
    if (m.hooks) {
      const index = problems.length;
      problems.push(hookProblem(['hooks']));
      const hooks = Object.keys(m.hooks);
      if (hooks.length) problems[index] = hookProblem(hooks);
      else problems.pop();
    }
    if (m.entities?.length) {
      const answered = new Set((m.contributes ?? []).flatMap((c) => ('answer' in c ? [c.to] : [])));
      const missing = PRIVACY.filter((point) => !answered.has(point));
      if (missing.length)
        problems.push(
          `it keeps tables but doesn't answer ${missing.join(' and ')}: add onExportAccount.add(…) and onDeleteAccount.add(…) (@buffcore/modules/privacy) to its contributes`,
        );
    }
  } finally {
    sensitive(m, problems);
  }
}

/** Marks, carries and destinations don't need to inspect contribution or hook values. */
function sensitive(m: ModuleManifest, problems: string[]): void {
  const declared = m.extension?.reads ?? [];
  const held = [
    ...(m.entities ?? []).flatMap((entity) => {
      const name = (entity as { meta?: { className?: string } }).meta?.className;
      return Object.values(name ? marksFor(name) : {});
    }),
    ...(m.routes ?? []).flatMap(({ route }) => route.carries ?? []),
  ];
  const undeclared = [...new Set(held)].filter((kind) => !declared.includes(kind));
  if (undeclared.length)
    problems.push(
      `it holds ${undeclared.join(', ')} (a field's mark or a route's carries) without declaring it: add it to its reads`,
    );
  const hosts = m.extension?.hosts ?? [];
  const outside = placesOf(m).filter((host) => !hosts.includes(host));
  if (outside.length)
    problems.push(
      `it sends people's data to ${outside.join(', ')}, which isn't in its hosts: a place is a host it calls, so list it in hosts too`,
    );
}

/** The hosts it sends people's data to (its manifest's `places`). */
const placesOf = (m: ModuleManifest) => [
  ...new Set((m.extension?.places ?? []).map((p) => p.host)),
];

/** What it declares beyond its grant, or that it has none. */
function beyondGrant(m: ModuleManifest, grant: ExtensionGrant | undefined, added: boolean) {
  if (!grant)
    return [
      'nothing grants it in buffcore.config.ts: install it with ape add, which shows what it asks for and writes its grant',
    ];
  const where = added ? 'its entry in .ape/added.json' : `ape add ${grant.package}`;
  const missing = (asked: readonly string[], given: readonly string[] = []) =>
    asked.filter((x) => !given.includes(x));
  const problems: string[] = [];
  const reads = missing(m.extension?.reads ?? [], grant.reads);
  if (reads.length)
    problems.push(
      `it reads ${reads.join(', ')}, which its grant doesn't give: grant it with ${where}`,
    );
  const hosts = missing(m.extension?.hosts ?? [], grant.hosts);
  if (hosts.length)
    problems.push(
      `it calls ${hosts.join(', ')}, which its grant doesn't give: grant it with ${where}`,
    );
  const places = missing(placesOf(m), grant.places);
  if (places.length)
    problems.push(
      `it sends people's data to ${places.join(', ')}, which its grant's places don't hold: grant it with ${where}`,
    );
  if (!uploadKindsFit(m.extension?.uploads) || !uploadKindsFit(grant.uploads)) {
    problems.push('uploads is a list of upload kind names in the manifest and its grant');
  } else {
    const uploads = missing(m.extension?.uploads ?? [], grant.uploads);
    if (uploads.length)
      problems.push(
        `it keeps files of kind ${uploads.join(', ')}, which its grant doesn't give: grant it with ${where}`,
      );
  }
  return problems;
}

function extensionLines(
  m: ModuleManifest,
  events: Readonly<Record<string, EventDef>>,
  grant: ExtensionGrant | undefined,
  added: boolean,
  lines: string[],
): void {
  if (!KEY.test(m.key)) {
    lines.push(
      'its key must be lowercase letters and digits, starting with a letter: it prefixes all it names',
    );
    return;
  }
  try {
    unprefixed(m, events, lines);
  } finally {
    unsafe(m, lines);
  }
  const actions = actionProblem(m);
  if (actions) lines.push(actions);
  lines.push(...beyondGrant(m, grant, added));
}

/**
 * Check every extension in the composition (those `defineExtension` made) and index what each may
 * do. Throws one line per problem, each naming the extension, its package and what to do.
 */
export function checkExtensions(
  modules: readonly ModuleManifest[],
  product: Pick<ProductConfig, 'extensions'> | undefined,
  moduleEvents: ReadonlyMap<string, Readonly<Record<string, EventDef>>>,
): ReadonlyMap<string, GrantedExtension> {
  const granted = new Map<string, GrantedExtension>();
  const problems: string[] = [];
  try {
    for (const m of modules) {
      if (!m.extension) continue;
      const fromList = addedGrants.get(m);
      const grant = fromList ?? product?.extensions?.[m.key];
      const lines: string[] = [];
      try {
        extensionLines(m, moduleEvents.get(m.key) ?? {}, grant, Boolean(fromList), lines);
      } finally {
        if (lines.length) {
          const who = extensionLabel(m.key, grant?.package);
          problems.push(...lines.map((line) => `${who}: ${line}.`));
        }
      }
      if (grant && !lines.length) {
        const { reads, hosts, uploads } = m.extension;
        granted.set(
          m.key,
          Object.freeze({
            package: grant.package,
            reads,
            hosts,
            ...(uploads?.length ? { uploads: Object.freeze([...uploads]) } : {}),
            added: Boolean(fromList),
          }),
        );
      }
    }
  } catch (error) {
    if (!problems.length) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error([...problems, ...(reason ? [reason] : [])].join('\n'), { cause: error });
  }
  if (problems.length) throw new Error(problems.join('\n'));
  return granted;
}
