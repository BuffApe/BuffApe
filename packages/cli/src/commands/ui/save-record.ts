import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { t as placesT } from '../extension/places-messages.ts';
import { VersionRefusal } from '../prototype/versions.ts';
import {
  type HostSaveInput,
  publishSave,
  type SaveSource,
  saveRefused,
  stagedHash,
  treeHashes,
} from './host-save.ts';
import { gitFor } from './save-git.ts';
import { savePathReason } from './save-paths.ts';

/** Refuse pending edits; the studio may extend only the product's committed approval history. */
async function placesBase(root: string, file: string, before: Buffer | undefined, head: string) {
  const git = gitFor(root);
  const entry = await git(['ls-tree', '-z', head, '--', file]);
  const committed = entry ? await git(['show', `${head}:./${file}`]) : undefined;
  const status = await git(['status', '--porcelain=v1', '--untracked-files=all', '--', file]);
  if ((before !== undefined) !== !!entry || status.trim())
    throw new VersionRefusal(placesT('places.uncommitted'));
  return committed;
}

/** Prepare the approval in memory; hosted bytes appear only after the local path check. */
export async function prepareRecord<T>(
  root: string,
  file: string,
  approve: (write?: boolean, committed?: string) => T | Promise<T>,
  source?: SaveSource,
  step: HostSaveInput['step'] = 'prototype-approval',
  beforePublish?: () => unknown,
  head = 'HEAD',
) {
  const reason = await savePathReason(root, [file]);
  if (reason) throw new VersionRefusal(reason);
  const before = await readFile(join(root, file)).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  const places = step === 'places-approval';
  const committed = places ? await placesBase(root, file, before, head) : undefined;
  const record = await approve(!places && !source?.save, committed);
  const approved =
    places || source?.save
      ? `${JSON.stringify(record, null, 2)}\n`
      : await readFile(join(root, file), 'utf8');
  const expected =
    places && !source?.save ? await stagedHash(root, head, file, approved) : undefined;
  const hosted =
    places || source?.save
      ? await publishSave(root, step, file, approved, source, beforePublish)
      : undefined;
  const authorized =
    hosted ??
    (expected
      ? async (tree: string) => {
          if ((await treeHashes(root, gitFor(root), tree, [file]))[0] !== expected)
            throw saveRefused('save_artifact_changed');
        }
      : undefined);
  return { before, record, approved, authorized };
}
