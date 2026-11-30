import type { Viewer } from '@buffcore/contracts/workbench';
import { prototypeCandidates, prototypeScreens } from './prototype-save-files.ts';
import { reviewedStep, type SaveBody } from './save-body.ts';
import { type Git, gitFor } from './save-git.ts';
import { names, t } from './save-messages.ts';
import { planningOwns, stepOwns } from './save-ownership.ts';
import { secretSavePath } from './save-paths.ts';
import { protectedSaveFiles, SaveRefusal } from './save-protection.ts';

export async function changedFiles(git: Git, head: string): Promise<string[]> {
  const tracked = head
    ? await git(['diff', '--name-only', '--no-renames', '--relative', '-z', head])
    : await git(['ls-files', '-z']);
  const untracked = await git(['ls-files', '--others', '--exclude-standard', '-z']);
  return [...new Set(`${tracked}${untracked}`.split('\0').filter(Boolean))]
    .filter((file) => file !== '.ape' && !file.startsWith('.ape/'))
    .sort();
}

export async function saveSelection(
  root: string,
  git: Git,
  head: string,
  changed: string[],
  body: SaveBody,
  automatic = false,
) {
  const requested = 'files' in body ? body.files : undefined;
  const protectedFiles = reviewedStep(body.step)
    ? await protectedSaveFiles(git, head, [...changed, ...(requested ?? [])])
    : [];
  const selectedProtected = requested?.filter((file) => protectedFiles.includes(file));
  if (selectedProtected?.length)
    throw new SaveRefusal(t('ui.save.protected', { files: names(selectedProtected) }));
  const safe = changed.filter(
    (file) =>
      !secretSavePath(file) &&
      !protectedFiles.includes(file) &&
      !/(?:^|\/)plan\/places\.json$/i.test(file),
  );
  const candidates = body.step === 'prototype' ? prototypeCandidates(root, safe) : safe;
  const { kinds, earlierSnapshots } = await fileKinds(
    git,
    head,
    candidates,
    reviewedStep(body.step),
  );
  const screens =
    body.step === 'prototype' && automatic && !requested
      ? await prototypeScreens(root, candidates)
      : new Set<string>();
  const files =
    body.step === 'level'
      ? candidates.filter((file) => file === 'plan/agents.md')
      : candidates.filter((file) =>
          requested
            ? requested.includes(file)
            : (stepOwns(body.step, file) ||
                screens.has(file) ||
                (body.step === 'prototype' && !automatic)) &&
              !earlierSnapshots.includes(file),
        );
  const other = changed.filter((file) => !files.includes(file));
  return { candidates, kinds, earlierSnapshots, files, other };
}

async function fileKinds(git: Git, head: string, candidates: string[], reviewed: boolean) {
  const statuses =
    reviewed && head
      ? (await git(['diff', '--name-status', '--no-renames', '--relative', '-z', head])).split('\0')
      : [];
  const byPath = new Map<string, string>();
  for (let i = 0; i + 1 < statuses.length; i += 2)
    byPath.set(statuses[i + 1] ?? '', statuses[i] ?? '');
  const earlierSnapshots = candidates.filter((file) => {
    const folder = /^prototype\/snapshots\/([^/]+)\//.exec(file)?.[1];
    return folder && !byPath.has(file) && !head.startsWith(folder);
  });
  const kinds = Object.fromEntries(
    candidates.map((file) => {
      const status = byPath.get(file);
      return [
        file,
        status === undefined || status === 'A' ? 'add' : status === 'D' ? 'delete' : 'modify',
      ];
    }),
  );
  return { kinds, earlierSnapshots };
}

/** Read once per poll, with the save's exact planning ownership and Git reader. */
export async function planningSaveFiles(
  root: string,
  viewer?: Viewer,
): Promise<string[] | undefined> {
  try {
    const git = gitFor(root, viewer);
    const head = (
      await git(['rev-parse', '--verify', 'HEAD']).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ETIMEDOUT') throw error;
        return '';
      })
    ).trim();
    return (await changedFiles(git, head)).filter(
      (file) => !secretSavePath(file) && planningOwns(file),
    );
  } catch {
    return undefined;
  }
}
