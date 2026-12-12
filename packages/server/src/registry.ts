import type { App } from './app.ts';
import { withExtensionHandler } from './extension-handler.ts';
import type { Ctx } from './module.ts';

// Registries and hook points (the kernel contract, §4). A registry belongs to the package whose key
// starts its name (`notifications.kinds` is notifications'): the owner makes the handle and exports
// it, other packages `add` entries by key in their manifest's `contributes`, and the owner reads
// the merged entries. `resolveComposition` merges them once, at start: an entry added twice, or
// one the owner's check refuses, stops the start; a contribution to a package that isn't composed
// is skipped. A hook point is a registry of functions, one per package, which its owner answers
// `all` (each, in composition order) or `first` (the first answer that isn't empty).

/** What a package adds in `contributes`: entries by key, or its answer to a hook point. */
export type Contribution =
  | { readonly to: string; readonly entries: Readonly<Record<string, unknown>> }
  | { readonly to: string; readonly answer: unknown };

/** The owner's check on an entry, run at start: a reason to refuse it, or nothing. */
export type EntryCheck<T> = (entry: T, key: string) => string | undefined;

/**
 * The owner's check on an entry once every package's are merged, with every registry's entries by
 * name: for an entry that names another's (a field added to a kind some package declares).
 */
export type ComposedCheck<T> = (
  entry: T,
  key: string,
  registries: ReadonlyMap<string, ReadonlyMap<string, unknown>>,
) => string | undefined;

export interface Registry<T> {
  readonly name: string;
  /** Entries by key, for a package's `contributes`. */
  add(entries: Readonly<Record<string, T>>): Contribution;
  /** Every entry, in composition order. */
  entries(app: App): ReadonlyMap<string, T>;
}

type Answer = (...args: never[]) => Promise<unknown>;

export interface HookPoint<F extends Answer, R> {
  readonly name: string;
  readonly mode: 'all' | 'first';
  /** This package's answer, for its `contributes`. */
  add(answer: F): Contribution;
  /** Every answer in composition order (`all`), or the first that isn't empty (`first`). */
  call(app: App, ...args: Parameters<F>): Promise<R>;
  /** The answers by package, in composition order, for an owner that calls each on its own. */
  answers(app: App): ReadonlyMap<string, F>;
}

/** The kernel's own hook points (`server.*`) belong to no package: they are always there. */
export const KERNEL = 'server';

const NAME = /^[a-z][a-z0-9-]*\.[A-Za-z0-9._-]+$/;

/** The package a registry belongs to: its name up to the first dot. */
export const ownerOf = (name: string): string => name.slice(0, name.indexOf('.'));

// Each owner's check by registry name, so the start finds it for entries a manifest's own fields
// bring (`purposes`, `services`, `switches`: they come without a handle).
const checks = new Map<string, EntryCheck<never>>();

/** The check the owner of `name` gave its registry, if any. */
export const checkOf = (name: string): EntryCheck<unknown> | undefined =>
  checks.get(name) as EntryCheck<unknown> | undefined;

const composedChecks = new Map<string, ComposedCheck<never>>();

/** The check on merged entries the owner of `name` gave its registry, if any. */
export const composedCheckOf = (name: string): ComposedCheck<unknown> | undefined =>
  composedChecks.get(name) as ComposedCheck<unknown> | undefined;

function named(name: string): string {
  if (!NAME.test(name)) {
    throw new Error(
      `"${name}" isn't a registry name: start it with its package's key, e.g. "notes.kinds"`,
    );
  }
  return name;
}

const NONE: ReadonlyMap<string, unknown> = new Map<string, unknown>();

/** The merged entries of a registry or hook point, by key. */
export const entriesOf = (app: App, name: string): ReadonlyMap<string, unknown> =>
  app.composition.registries.get(name) ?? NONE;

/** A registry `name` owns, with its check on each entry: `registry<KindDef>('notes.kinds', { check })`. */
export function registry<T>(
  name: string,
  options: { check?: EntryCheck<T>; checkComposed?: ComposedCheck<T> } = {},
): Registry<T> {
  named(name);
  if (options.check) checks.set(name, options.check as EntryCheck<never>);
  else checks.delete(name);
  if (options.checkComposed)
    composedChecks.set(name, options.checkComposed as ComposedCheck<never>);
  else composedChecks.delete(name);
  return {
    name,
    add: (entries) => ({ to: name, entries }),
    entries: (app) => entriesOf(app, name) as ReadonlyMap<string, T>,
  };
}

/** Call every answer, in order. */
export async function answerAll(answers: Iterable<unknown>, args: unknown[]): Promise<unknown[]> {
  const results: unknown[] = [];
  for (const fn of answers) results.push(await (fn as (...a: unknown[]) => unknown)(...args));
  return results;
}

/** The first answer that isn't null or undefined, or null. */
export async function answerFirst(answers: Iterable<unknown>, args: unknown[]): Promise<unknown> {
  for (const fn of answers) {
    const result = await (fn as (...a: unknown[]) => unknown)(...args);
    if (result !== undefined && result !== null) return result;
  }
  return null;
}

async function answerExtensions(app: App, name: string, [ctx, ...args]: unknown[]) {
  const results: unknown[] = [];
  for (const [owner, fn] of entriesOf(app, name)) {
    const answer = fn as (ctx: Ctx, ...args: unknown[]) => Promise<unknown>;
    results.push(await withExtensionHandler(ctx as Ctx, owner, (owned) => answer(owned, ...args)));
  }
  return results;
}

/** A hook point `name` owns, answered by every package (`all`) or by the first that answers (`first`). */
export function hookPoint<F extends (ctx: Ctx, ...args: never[]) => Promise<unknown>>(
  name: string,
  mode: 'all',
  options: { extensionContext: true },
): HookPoint<F, Awaited<ReturnType<F>>[]>;
export function hookPoint<F extends Answer>(
  name: string,
  mode: 'all',
): HookPoint<F, Awaited<ReturnType<F>>[]>;
export function hookPoint<F extends Answer>(
  name: string,
  mode: 'first',
): HookPoint<F, Awaited<ReturnType<F>> | null>;
export function hookPoint<F extends Answer>(
  name: string,
  mode: 'all' | 'first',
  options?: { extensionContext: true },
) {
  named(name);
  return {
    name,
    mode,
    add: (answer: F): Contribution => ({ to: name, answer }),
    call: (app: App, ...args: Parameters<F>) =>
      options?.extensionContext
        ? answerExtensions(app, name, args)
        : (mode === 'all' ? answerAll : answerFirst)(entriesOf(app, name).values(), args),
    answers: (app: App) => entriesOf(app, name) as ReadonlyMap<string, F>,
  };
}
