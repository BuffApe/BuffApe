// Launched only by compatible-extract. This process returns declarations, never verdicts.
import { writeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { Composition, ModuleManifest } from '@buffcore/server';
import { extractCatalogs } from './compatible-catalogs.ts';
import type { ExtractionInput } from './compatible-extract.ts';
import { extractManifest } from './compatible-manifest.ts';

const [entry] = process.argv.slice(2);
for (const name of Object.keys(process.env))
  if (!['PATH', 'SYSTEMROOT'].includes(name.toUpperCase())) delete process.env[name];
try {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  const input: ExtractionInput = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const loaded = (await import(pathToFileURL(entry as string).href)).default;
  const manifest = input.key
    ? (loaded as Composition).modules.find((m) => m.key === input.key)
    : (loaded as ModuleManifest);
  const valid =
    typeof manifest?.key === 'string' &&
    manifest.key.length > 0 &&
    typeof manifest.description === 'string' &&
    manifest.description.length > 0;
  const message = valid
    ? {
        manifest: extractManifest(manifest, input.settings?.[manifest.key]),
        catalogs: await extractCatalogs(manifest, input.catalogs),
      }
    : { manifest: null, catalogs: [] };
  const bytes = Buffer.from(`${JSON.stringify(message)}\n`);
  let offset = 0;
  while (offset < bytes.length) offset += writeSync(3, bytes, offset);
} catch {
  process.exitCode = 1;
}
