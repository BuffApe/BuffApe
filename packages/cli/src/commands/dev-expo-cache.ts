import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

/** The app's `@buffcore/*` packages as installed: each one's version and folder (`ape link` moves it). */
export function buffcorePackages(app: string): string {
  const dir = join(app, 'node_modules', '@buffcore');
  const names = existsSync(dir) ? readdirSync(dir).sort() : [];
  return JSON.stringify(
    names.map((name) => {
      const folder = realpathSync(join(dir, name));
      const { version } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
      return `${name}@${version} ${folder}`;
    }),
  );
}

/**
 * True once after the app's `@buffcore/*` packages change (an upgrade, `ape link` or unlink), and
 * on the first start: Metro's cache would otherwise keep bundling the old ones. Records what this
 * start runs with in `.ape/expo-buffcore.json`.
 */
export function clearExpoCache(root: string, app: string): boolean {
  const file = join(root, '.ape', 'expo-buffcore.json');
  const now = buffcorePackages(app);
  if (existsSync(file) && readFileSync(file, 'utf8') === now) return false;
  mkdirSync(join(root, '.ape'), { recursive: true });
  writeFileSync(file, now);
  return true;
}
