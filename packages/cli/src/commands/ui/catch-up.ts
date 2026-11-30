import type { Viewer } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { t } from '../change-merge.en.ts';
import {
  defaultMergeTools,
  dirty,
  hasMerge,
  type MergeRefs,
  type MergeResult,
  type MergeTools,
  withMigrationCheck,
} from '../change-merge.ts';
import { hostGit } from '../safe-git.ts';
import { shownFiles } from '../shown-files.ts';
import { en } from './catch-up.en.ts';
import { es } from './catch-up.es.ts';
import { approvalIdentity, identityEnv } from './save-git.ts';

const messages = createI18n({ catalogs: [{ en, es }] });
export type CatchUpResult = MergeResult;
const refusal = (reason: 'dirty' | 'busy' | 'held'): CatchUpResult => ({
  ok: false,
  reason,
  detail: t(`change.merge.${reason}`),
});

/** Share merge's lock and checkout checks; only the change checkout is ever merged into. */
export async function catchUpOne(
  root: string,
  change: string,
  tools?: MergeTools,
  viewer?: Pick<Viewer, 'name' | 'email'>,
): Promise<CatchUpResult> {
  try {
    const selected = tools ?? (await catchUpTools(root, viewer));
    return await withMigrationCheck(root, change, selected, (refs) =>
      catchUpChecked(refs, selected.git),
    );
  } catch {
    return refusal('held');
  }
}

/** The person's name on the catch-up's merge commit; the change checkout's hooks never run. */
async function catchUpTools(
  root: string,
  viewer?: Pick<Viewer, 'name' | 'email'>,
): Promise<MergeTools> {
  const env = identityEnv(
    await approvalIdentity(root, viewer?.email ?? viewer?.name, viewer?.name),
  );
  return {
    ...defaultMergeTools,
    // The Save's limit for one git step: a hung merge is stopped, never waited on.
    git: async (cwd, args, maxBuffer) =>
      (await hostGit(cwd, args, { maxBuffer, env, timeout: 120_000 })).trim(),
  };
}

async function catchUpChecked(
  { tree, main, old }: MergeRefs,
  git: MergeTools['git'],
): Promise<CatchUpResult> {
  if ((await hasMerge(tree.path, git)) || (main && (await hasMerge(main.path, git))))
    return refusal('busy');
  if (await dirty(tree.path, git)) return refusal('dirty');
  try {
    await git(tree.path, ['merge', '--no-edit', old]);
    return { ok: true, commit: await git(tree.path, ['rev-parse', 'HEAD']) };
  } catch {
    const files = (await git(tree.path, ['diff', '--name-only', '--diff-filter=U', '-z']))
      .split('\0')
      .filter(Boolean);
    if (await hasMerge(tree.path, git)) await git(tree.path, ['merge', '--abort']);
    if (!files.length) return refusal('held');
    return conflictRefusal(files);
  }
}

/** Paths are display data for the person, never a chat instruction or an unbounded list. */
function conflictRefusal(files: string[]): CatchUpResult {
  const locale = /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '') ? 'es' : 'en';
  const more = (count: number) => messages.t(locale, 'ui.catchUp.more', { count });
  return {
    ok: false,
    reason: 'conflict',
    detail: messages.t(locale, 'ui.catchUp.conflict', {
      files: shownFiles(files, locale, more),
    }),
  };
}
