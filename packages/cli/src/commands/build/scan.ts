// `ape build`'s secret scan: the JavaScript a build makes, read with `ape check secrets`' rules.
// The web build's own folders, once made; a phone build's app first, bundled as its build bundles
// it but in plain JavaScript (the APK and the IPA hold Hermes bytecode), so a leak stops it before
// anything leaves for Docker, Expo's service or the Mac. Only the product's allowlist passes a
// value: a secret in an EXPO_PUBLIC_* or VITE_* setting fails like any other, while public values
// (addresses, publishable keys, the Turnstile site key) match no rule.
import { readdir, readFile, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { ALLOWLIST, allowedValues, isSkipped, secretHits } from '../check-secrets.ts';
import { quote, type Runner } from './runner.ts';
import { addresses, type Target } from './target.ts';

/** `file: rule` for each secret in the folders' files, the file from the product's root. */
export async function scanBundle(root: string, dirs: readonly string[]): Promise<string[]> {
  const allowed = allowedValues(root);
  const hits: string[] = [];
  for (const dir of dirs) {
    for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
      const file = join(entry.parentPath, entry.name);
      if (!entry.isFile() || isSkipped(file)) continue;
      const bytes = await readFile(file);
      if (isSkipped(file, bytes)) continue;
      const rules = new Set(secretHits(bytes.toString('utf8'), allowed).map((hit) => hit.rule));
      for (const rule of rules) hits.push(`${relative(root, file).replaceAll('\\', '/')}: ${rule}`);
    }
  }
  return hits;
}

/** Why the build fails when the folders' JavaScript holds a secret; nothing when it holds none. */
export async function leaksIn(root: string, dirs: readonly string[]): Promise<string | undefined> {
  const hits = await scanBundle(root, dirs);
  if (hits.length === 0) return undefined;
  return `Secrets in the build (each named, never its value): ${hits.join('; ')}. Keep secrets on the server, out of the app and its EXPO_PUBLIC_ settings; a value public by design goes in ${ALLOWLIST}.`;
}

/** A phone build's first step: its app's JavaScript in `<platform>/bundle/`, then read. */
export async function phoneLeaks(
  target: Target,
  app: string,
  platform: 'android' | 'ios',
  run: Runner,
): Promise<string | undefined> {
  const dir = join(target.folder, platform, 'bundle');
  await rm(dir, { recursive: true, force: true });
  const { api } = addresses(target.root);
  const env = { NODE_ENV: 'production', ...(api ? { EXPO_PUBLIC_API_URL: api } : {}) };
  const command = `pnpm exec expo export --platform ${platform} --no-bytecode --output-dir ${quote(dir)}`;
  // shortcut: bundles the files here while Android and the Mac build the commit (the same unless
  // changed); bundle inside their builds if the two ever need to differ.
  if (run(command, { cwd: app, env }).code !== 0)
    return "Bundling the app's JavaScript to check it for secrets failed: see what Expo said above.";
  return leaksIn(target.root, [dir]);
}
