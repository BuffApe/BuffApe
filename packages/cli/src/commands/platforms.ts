// `ape enable ios|android [--id <id>]` and `ape disable ios|android`: a product's phone apps. The
// list lives in buffcore.config.ts, each store ID in apps/app/app.json (store-id.ts). Nothing is
// removed by disabling, and `web` is always listed.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { defineProduct, type Platform } from '@buffcore/config';
import { findRoot, loadProduct } from '../project.ts';
import { printJson } from './json.ts';
import { hasList, inOrder, listedPlatforms, setPlatformsText, t } from './platforms-list.ts';
import {
  hasApp,
  isPlaceholder,
  type PhonePlatform,
  STORE_ID,
  setStoreId,
  storeIdOf,
} from './store-id.ts';

/** The same check as loading buffcore.config.ts, for a list not written yet. */
const checkList = async (root: string, list: readonly Platform[]) =>
  defineProduct({ ...(await loadProduct(root)), platforms: list });

/** Rewrite the `platforms: [...]` list, keeping the rest of the file as written; checked first. */
export async function writePlatforms(root: string, list: readonly Platform[]): Promise<void> {
  const file = join(root, 'buffcore.config.ts');
  const text = await readFile(file, 'utf8');
  if (!hasList(text)) throw new Error(t('platforms.noList'));
  await checkList(root, list);
  await setPlatformsText(root, list);
}

export interface PlatformOptions {
  id?: string;
  force?: boolean;
  json?: boolean;
  root?: string;
  /** One typed answer; the terminal when there is one. Never used with `json`. */
  ask?: (question: string) => Promise<string>;
}

/** What `--json` prints. */
export interface PlatformResult {
  ok: true;
  platform: PhonePlatform;
  enabled: boolean;
  changed: boolean;
  platforms: Platform[];
  /** The platform's store ID now in app.json; null with no app. */
  id: string | null;
}

function phone(name: string): PhonePlatform {
  if (name === 'web') throw new Error(t('platforms.webFixed'));
  if (name !== 'ios' && name !== 'android') throw new Error(t('platforms.unknown', { name }));
  return name;
}

async function typed(question: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await terminal.question(question);
  } finally {
    terminal.close();
  }
}

function checked(id: string): string {
  if (!STORE_ID.test(id)) throw new Error(t('platforms.badId', { id }));
  if (isPlaceholder(id)) throw new Error(t('platforms.placeholder', { id }));
  return id;
}

/** The ID to set: `--id`, or asked while the app still holds the placeholder; undefined to keep. */
async function wanted(platform: PhonePlatform, current: string | undefined, o: PlatformOptions) {
  if (o.id !== undefined) return checked(o.id);
  if (!isPlaceholder(current)) return undefined;
  const ask = o.json ? undefined : (o.ask ?? (process.stdin.isTTY ? typed : undefined));
  if (!ask) throw new Error(t('platforms.needId', { platform }));
  return checked((await ask(t('platforms.ask', { platform }))).trim());
}

async function result(
  root: string,
  platform: PhonePlatform,
  enabled: boolean,
  changed: boolean,
  platforms: Platform[],
): Promise<PlatformResult> {
  return {
    ok: true,
    platform,
    enabled,
    changed,
    platforms,
    id: (await storeIdOf(root, platform)) ?? null,
  };
}

/** `ape enable ios|android`: list it and set its store ID; running it again changes nothing. */
export async function enablePlatform(name: string, o: PlatformOptions = {}) {
  const platform = phone(name);
  const root = o.root ?? findRoot();
  const listed = await listedPlatforms(root);
  const current = await storeIdOf(root, platform);
  const id = hasApp(root) || o.id !== undefined ? await wanted(platform, current, o) : undefined;
  if (id && !isPlaceholder(current) && current !== id && !o.force)
    throw new Error(t('platforms.locked', { platform, current: String(current) }));
  const platforms = inOrder([...listed, platform]);
  const setting = hasApp(root) && id !== undefined && id !== current;
  const listing = !listed.includes(platform);
  // Nothing is written until the new list is known good, so a refusal leaves both files alone.
  if (listing) await checkList(root, platforms);
  if (setting) await setStoreId(root, platform, id);
  if (listing) await writePlatforms(root, platforms);
  return result(root, platform, true, listing || setting, platforms);
}

/** `ape disable ios|android`: unlist it; its code and its store ID stay. */
export async function disablePlatform(name: string, o: PlatformOptions = {}) {
  const platform = phone(name);
  const root = o.root ?? findRoot();
  const listed = await listedPlatforms(root);
  const platforms = listed.filter((p) => p !== platform);
  const listing = listed.includes(platform);
  if (listing) await writePlatforms(root, platforms);
  return result(root, platform, false, listing, platforms);
}

const say = (r: PlatformResult) => {
  const platform = r.platform;
  const id = r.id && r.enabled ? t('platforms.idIs', { id: r.id }) : '';
  if (r.enabled) return t(r.changed ? 'platforms.on' : 'platforms.already', { platform, id });
  return t(r.changed ? 'platforms.off' : 'platforms.alreadyOff', { platform });
};

/** The command: `--json` prints one result (exit 2 when refused); otherwise a sentence. */
export async function platformCommand(
  turn: 'enable' | 'disable',
  name: string,
  options: PlatformOptions,
): Promise<void> {
  const work = () =>
    turn === 'enable' ? enablePlatform(name, options) : disablePlatform(name, options);
  if (options.json) return printJson(work);
  try {
    console.log(say(await work()));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
