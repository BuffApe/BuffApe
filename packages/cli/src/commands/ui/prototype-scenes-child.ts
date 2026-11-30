// The studio runs this file only in a fresh, bounded child, never in its polling process.
import { writeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

try {
  const prototype = (await import(pathToFileURL(process.argv[2] ?? '').href)).default;
  const scenes = prototype.scenes.map(
    ({ key, title, surface }: { key: unknown; title: unknown; surface: unknown }) => ({
      key,
      title,
      surface,
    }),
  );
  writeSync(3, JSON.stringify({ ok: true, scenes }));
  process.exit(0);
} catch {
  process.exit(1);
}
