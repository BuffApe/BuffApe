import { existsSync, lstatSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import type { Platform } from '@buffcore/config';
import { createI18n } from '@buffcore/i18n';
import { findRoot, loadProduct, uiFolder } from '../project.ts';
import { en } from './phone-peers.en.ts';
import { es } from './phone-peers.es.ts';
import { boundedText } from './ui/bounded-text.ts';
import { commandLocale } from './ui/commands.ts';

/**
 * The app shell's phone-only peers: imported only from its `.native` files, so web and tests pass
 * without them. A test ties this list to app-shell's `peerDependencies`.
 */
export const phonePeers = ['expo-web-browser', 'react-native-webview'];
const messages = createI18n({ catalogs: [{ en, es }] });

/** The studio reads only a regular, bounded manifest inside the product. */
function appShellListed(root: string, ...parts: string[]): boolean {
  try {
    let path = root;
    for (const part of parts) {
      path = join(path, part);
      if (!lstatSync(path).isDirectory()) return false;
    }
    path = join(path, 'package.json');
    if (!lstatSync(path).isFile()) return false;
    const manifest = JSON.parse(boundedText(path, 64 * 1024)) as {
      dependencies?: Record<string, string>;
    };
    return Boolean(manifest.dependencies?.['@buffcore/app-shell']);
  } catch {
    return false;
  }
}

/** Installed means the bundler finds it from the app's folder: node resolution, upward. */
function installed(from: string, name: string): boolean {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'node_modules', name, 'package.json'))) return true;
    if (dirname(dir) === dir) return false;
  }
}

/** A product builds for phones when it lists ios or android. */
export const hasPhone = (platforms: readonly Platform[]): boolean =>
  platforms.includes('ios') || platforms.includes('android');

/**
 * One refusal for the CLI and the studio: the phone peers the app cannot resolve, when a phone
 * platform is asked for, and the command that adds them (`expo install` picks the versions that
 * match the app's SDK).
 */
export function phonePeerRefusal(root: string, platforms: readonly Platform[]): string | undefined {
  if (!hasPhone(platforms)) return;
  const app = uiFolder(root, 'app');
  if (!app) return;
  const parts = relative(root, app).split(sep);
  if (!appShellListed(root, ...parts)) return;
  const missing = phonePeers.filter((name) => !installed(app, name));
  if (!missing.length) return;
  const command = ['npx expo install', ...missing].join(' ');
  return messages.t(commandLocale(), 'phonePeers.missing', { command, folder: parts.join('/') });
}

/** `ape check` with no subcommand. The CLI prints a thrown refusal and exits 1. */
export async function checkPhonePeers(): Promise<void> {
  const root = findRoot();
  const { platforms } = await loadProduct(root);
  const refusal = phonePeerRefusal(root, platforms);
  if (refusal) throw new Error(refusal);
}
