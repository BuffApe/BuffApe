import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import type { ModuleManifest } from '@buffcore/server';
import { findRoot, loadComposition } from '../../project.ts';
import { readEditConfig } from './config-text.ts';
import { readGrants } from './grants.ts';
import { approvePlaces, localSigner, type Place, placesMissing } from './places-approval.ts';
import { t } from './places-messages.ts';

export interface PlacesTerminal {
  interactive: boolean;
  log(line: string): void;
  question(prompt: string): Promise<string>;
}
export const terminal: PlacesTerminal = {
  interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  log: (line) => console.log(line),
  async question(prompt) {
    const input = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return await input.question(prompt);
    } finally {
      input.close();
    }
  },
};

/** The same prompt for add and the explicit terminal command; flags never enter it. */
export async function promptPlaces(
  root: string,
  io: PlacesTerminal = terminal,
  manifests?: readonly ModuleManifest[],
  wanted?: readonly Place[],
  read = readGrants,
): Promise<void> {
  const config = () => readFileSync(join(root, 'buffcore.config.ts'), 'utf8');
  const before = config();
  const missing = placesMissing(root, await read(root)).filter(
    (place) =>
      !wanted || wanted.some((p) => p.extension === place.extension && p.host === place.host),
  );
  if (!missing.length) return;
  // Non-interactive runs still print the pairs before explaining how a person approves them.
  const modules = manifests ?? (await loadComposition(root).catch(() => ({ modules: [] }))).modules;
  for (const place of missing) {
    io.log(t('places.pair', { ...place }));
    const detail = modules
      .find((m) => m.key === place.extension)
      ?.extension?.places?.find((p) => p.host === place.host);
    io.log(
      t('places.details', {
        who: detail?.who ?? t('places.unspecified'),
        fields: detail ? new Intl.ListFormat().format([...detail.fields]) : t('places.unspecified'),
      }),
    );
  }
  if (!io.interactive || process.env.CI) return io.log(t('places.terminal'));
  if ((await io.question(t('places.question'))).trim() !== 'yes')
    return io.log(t('places.declined'));
  // Never sign grants changed while the person was reading and answering the prompt.
  if (config() !== before) throw new Error(t('places.terminal'));
  await approvePlaces(root, localSigner(root), undefined, missing, true, undefined, read);
  io.log(
    t(
      placesMissing(root, await read(root)).some((p) =>
        missing.some((m) => m.extension === p.extension && m.host === p.host),
      )
        ? 'places.waiting'
        : 'places.saved',
    ),
  );
}

export async function approvePlacesCommand(root = findRoot(), io = terminal): Promise<void> {
  await promptPlaces(root, io);
  process.exitCode = placesMissing(root, await readGrants(root)).length ? 1 : 0;
}

export function promptAddedPlaces(
  root: string,
  manifest: ModuleManifest,
  steps: Pick<PlacesTerminal, 'interactive' | 'log'>,
) {
  if (!manifest.extension?.places?.length) return;
  return promptPlaces(
    root,
    {
      ...terminal,
      interactive: steps.interactive && terminal.interactive,
      log: steps.log,
    },
    [manifest],
    (manifest.extension?.places ?? []).map(({ host }) => ({ extension: manifest.key, host })),
    async (dir) => (await readEditConfig(dir)).grants,
  );
}
