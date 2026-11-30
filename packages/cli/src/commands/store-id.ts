// A phone app's store ID lives only in apps/app/app.json (`expo.ios.bundleIdentifier`,
// `expo.android.package`): Expo and EAS read it there, so it has one place.
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { t } from './platforms-list.ts';
import { surfaceDir } from './prototype/export.ts';

export type PhonePlatform = 'ios' | 'android';

/** A reverse-domain ID: dot-separated words that start with a letter. */
export const STORE_ID = /^[a-zA-Z]\w*(\.[a-zA-Z]\w*)+$/;

const KEYS: Record<PhonePlatform, { key: string; read: (expo: AppJson) => unknown }> = {
  ios: { key: 'bundleIdentifier', read: (expo) => expo.ios?.bundleIdentifier },
  android: { key: 'package', read: (expo) => expo.android?.package },
};

interface AppJson {
  ios?: { bundleIdentifier?: unknown };
  android?: { package?: unknown };
}

/** What `ape create` writes until the product picks its own. */
export const isPlaceholder = (id: string | undefined) => !id || id.startsWith('com.example.');

const fileOf = (root: string) => {
  const app = surfaceDir(root, 'app');
  return app ? join(app, 'app.json') : undefined;
};

/** Whether the product has an app with an app.json. */
export const hasApp = (root: string) => {
  const file = fileOf(root);
  return Boolean(file && existsSync(file));
};

const idIn = (text: string, platform: PhonePlatform): string | undefined => {
  const value = KEYS[platform].read((JSON.parse(text) as { expo?: AppJson }).expo ?? {});
  return typeof value === 'string' ? value : undefined;
};

/** The platform's store ID in the app's app.json; undefined with no app or no such key. */
export async function storeIdOf(root: string, platform: PhonePlatform) {
  const file = fileOf(root);
  return file && hasApp(root) ? idIn(await readFile(file, 'utf8'), platform) : undefined;
}

/** Set the platform's ID in place (the rest of app.json stays as written); false with no app. */
export async function setStoreId(root: string, platform: PhonePlatform, id: string) {
  const file = fileOf(root);
  if (!file || !hasApp(root)) return false;
  const text = await readFile(file, 'utf8');
  const { key } = KEYS[platform];
  // The same key can appear elsewhere (a plugin's settings): the one that sets the platform's ID,
  // read back from the parsed file, is the one to change.
  const pattern = new RegExp(String.raw`("${key}"\s*:\s*)"[^"]*"`, 'g');
  for (const found of text.matchAll(pattern)) {
    const [whole, head = ''] = found;
    const next = `${text.slice(0, found.index)}${head}"${id}"${text.slice(found.index + whole.length)}`;
    if (idIn(next, platform) !== id) continue;
    await writeFile(file, next);
    return true;
  }
  throw new Error(t('platforms.noKey', { key, file }));
}
