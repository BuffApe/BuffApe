// The studio runs this file only in a fresh, bounded child, never in its polling process.
import { writeSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

try {
  const prototype = (await import(pathToFileURL(process.argv[2] ?? '').href)).default;
  // The comp's scenes (`comp/`) are snapshotted apart and never listed among the scenes.
  const scenes = prototype.scenes
    .filter(({ key }: { key: unknown }) => !(typeof key === 'string' && key.startsWith('comp/')))
    .map(
      ({ key, title, surface, view }: Record<'key' | 'title' | 'surface' | 'view', unknown>) => ({
        key,
        title,
        surface,
        // A named view only; a component has no name the studio can follow to its files.
        ...(typeof view === 'string' ? { view } : {}),
      }),
    );
  writeSync(3, JSON.stringify({ ok: true, scenes }));
  process.exit(0);
} catch {
  process.exit(1);
}
