import { prototypeVersionsSchema } from '@buffcore/contracts/approvals';
import type { MarkBuiltBody } from '@buffcore/contracts/workbench';
import { readChanges } from '../change-file.ts';
import { needsPrototype, readTree } from '../change-screens.ts';
import { approvedIn, readVersions } from '../prototype/versions.ts';
import { hostGit, localGitEnv } from '../safe-git.ts';
import { hostedVersions } from './approval-artifact.ts';
import { authorityFor } from './approval-authority.ts';
import { HostSaveRefusal } from './host-save.ts';
import { planHistory } from './plan-history.ts';
import { versionOnMain } from './prototype-main.ts';
import type { UiRequest } from './routes.ts';
import { commitFiles } from './save-commit.ts';
import { failure } from './save-failure.ts';
import { approvalGit, gitFor } from './save-git.ts';
import { guard } from './save-guard.ts';
import { t } from './save-messages.ts';
import { authorityVersion } from './studio-versions.ts';

async function completionBase(root: string, body: MarkBuiltBody, request: UiRequest) {
  try {
    const { changes } = await readChanges(root);
    const matches = changes.filter(({ id }) => id === body.change);
    const change = matches[0];
    if (matches.length !== 1 || !change) return;
    const { main, done, shallow } = await planHistory(root, matches, true);
    if (shallow) return null;
    if (!main || !done || done.has(change)) return;
    if (
      change.noScreens &&
      !(await needsPrototype(root, change.id, await readTree(root, main).catch(() => [])))
    )
      return;
    if (!(await versionOnMain(root, body.commit, main))) return;
    const context = authorityFor(request);
    const record = context
      ? await hostedVersions(root, authorityVersion(root, change.id), context)
      : readVersions(root, change.id);
    const version = approvedIn(record, change.id);
    if (
      version.version !== body.version ||
      version.version !== record.versions.at(-1)?.version ||
      version.commit !== body.commit
    )
      return;
    if (!context) {
      const saved = prototypeVersionsSchema.parse(
        JSON.parse(
          await hostGit(root, ['show', `${main}:./prototype/versions/${change.id}.json`], {
            env: localGitEnv,
            timeout: 10_000,
          }),
        ),
      );
      if (
        saved.change !== record.change ||
        saved.versions.at(-1)?.version !== version.version ||
        JSON.stringify(saved.approved) !== JSON.stringify(record.approved) ||
        JSON.stringify(approvedIn(saved, change.id)) !== JSON.stringify(version)
      )
        return;
    }
    return main;
  } catch {
    return undefined;
  }
}

const completionRefusal = (base: string | null | undefined) =>
  t(base === null ? 'ui.save.markBuiltShallow' : 'ui.save.markBuiltUnavailable');

/** The save owns the commit, its hooks, and the expected-head update. No working files are saved. */
export async function saveBuildCompletion(root: string, body: MarkBuiltBody, request: UiRequest) {
  const viewer = request.identity?.viewer;
  if (!viewer?.own) return { ok: false, detail: t('ui.save.markBuiltUnavailable') };
  try {
    const git = request.hosted ? gitFor(root, viewer) : await approvalGit(root);
    const refusal = await guard(root, git);
    if (refusal) return { ok: false, detail: refusal };
    const main = await completionBase(root, body, request);
    if (!main) return { ok: false, detail: completionRefusal(main) };
    return await commitFiles(root, git, { step: 'build' }, main, [], () => guard(root, git), {
      source: request,
      completion: {
        change: body.change,
        check: async () => {
          const current = await completionBase(root, body, request);
          return current === main ? undefined : completionRefusal(current);
        },
      },
    });
  } catch (error) {
    return error instanceof HostSaveRefusal ? error.result() : failure(error);
  }
}
