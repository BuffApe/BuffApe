import type { SafeDiagnostics } from '@buffcore/contracts/workbench';
import { effectiveLevel } from '../agents-file.ts';
import {
  context,
  defaultMergeTools,
  type MergeGit,
  type MergeResult,
  type MergeTools,
  mergeOne,
} from '../change-merge.ts';
import { unsavedPaths } from '../change-merge-clean.ts';
import { mainCommit } from '../main-ref.ts';
import type { MergeAuthority } from '../prototype/merge-approval.ts';
import { hostGit } from '../safe-git.ts';
import { sweepAfterMerge } from '../worktree-sweep.ts';
import { hostMergeAuthority } from './approval-artifact.ts';
import { authorityFor } from './approval-authority.ts';
import { protectAutoLinks } from './autopilot-links.ts';
import {
  type MainDirtyCheckout,
  mainDirtyNotice,
  type ObserveDirtyMain,
} from './autopilot-main-dirty.ts';
import { AutoAsk, autoPerson, autoT } from './autopilot-person.ts';
import { autoProtection } from './autopilot-protection.ts';
import type { TurnPerson } from './chat/person.ts';
import { ChatStore } from './chat/store.ts';
import { writesInChange } from './chat/worktree.ts';
import { mergeContext, mergeWaiting } from './merge-authority.ts';
import { runMergeCheck, withCheckSnapshots } from './merge-check.ts';
import { delegatedTools, waitingMerge } from './merge-delegation.ts';
import { heldMerge, mergeHeld, mergeHoldPath, publishAutomatic } from './merge-hold.ts';
import { viewerMergeTools } from './merge-route.ts';
import { checkAfterMerge } from './post-merge.ts';

/** The person's merge, with additional automatic holds before checks and the final ref move. */
export async function automaticMerge(
  root: string,
  change: string,
  person: TurnPerson | undefined,
  allowed: () => boolean,
  fixtureTools?: MergeTools,
  agent?: string,
  signal?: AbortSignal,
  chatId?: string,
  expectedHead?: string,
  observeDirty?: ObserveDirtyMain,
): Promise<MergeResult & { mainDirty?: MainDirtyCheckout }> {
  const holdFile = mergeHoldPath(root);
  if (!holdFile || mergeHeld(holdFile)) return heldMerge();
  if (person?.mergeSignal)
    signal = signal ? AbortSignal.any([signal, person.mergeSignal]) : person.mergeSignal;
  const actor = autoPerson(root, person, 'build');
  const delegation = mergeContext(person ?? {}, agent);
  if (!delegation || expectedHead) requireTurnEnd(root, change, chatId, Boolean(expectedHead));
  if (await waitingMerge(root, change, Boolean(delegation))) return mergeWaiting();
  const base = fixtureTools ?? (actor.viewer ? viewerMergeTools(actor.viewer) : defaultMergeTools);
  const context = person && authorityFor(person, agent);
  const authority = context ? hostMergeAuthority(context) : undefined;
  // Autopilot's holds ask the person first: the shared merge then refuses before any check runs.
  const guard = protectionGuard(root, person, () => allowed() && !signal?.aborted, base);
  // Porcelain status needs the leading space in an unstaged entry's two status columns.
  const read: MergeGit =
    fixtureTools?.git ??
    ((cwd, args) => (args[0] === 'status' ? hostGit(cwd, args) : base.git(cwd, args)));
  await requireUnmerged(root, change, read, guard);
  const state: MergeState = {};
  const tools = automaticTools(
    root,
    person,
    allowed,
    base,
    authority,
    signal,
    state,
    Boolean(delegation),
    holdFile,
    observeDirty,
  );
  const result = await mergeOne(
    root,
    change,
    delegatedTools(
      root,
      { ...tools, expectedHead },
      delegation,
      signal,
      () => allowed() && effectiveLevel(root) === 'auto',
      false,
      holdFile,
    ),
    authority,
  );
  if (result.ok) sweepAfterMerge(root);
  if (state.refusal) throw state.refusal;
  const mainDirty = state.mainDirty;
  if (mainDirty && !result.ok && result.reason === 'dirty')
    return {
      ...result,
      detail: await mainDirtyNotice(mainDirty),
      mainDirty,
      diagnostics: undefined,
    };
  if (!result.ok && result.reason === 'checks') {
    // Autopilot's words are typed: the sentence says which step failed; the output tail is the
    // person's door only and goes no further.
    const { failure, ...plain } = result;
    if (!failure && state.diagnostics)
      return { ...plain, detail: undefined, diagnostics: state.diagnostics };
    return checkAfterMerge(root, plain, undefined, signal, change);
  }
  return checkAfterMerge(root, result, undefined, signal, change);
}

function requireTurnEnd(root: string, change: string, chatId?: string, resuming = false): void {
  const store = new ChatStore(root);
  const chat = chatId ? store.get(chatId) : null;
  const last = resuming
    ? chat?.messages.findLast((entry) => entry.end || entry.from !== 'system')
    : chat?.messages.at(-1);
  const end = resuming && last?.from !== 'system' ? undefined : last?.end;
  if (
    !chat ||
    (!writesInChange(chat) && !(resuming && chat.work === 'validation')) ||
    chat.change !== change ||
    !end ||
    end.failed ||
    store.process(chat.id) !== null
  )
    throw new AutoAsk(autoT('auto.turn'));
}

interface MergeState {
  refusal?: Error;
  diagnostics?: SafeDiagnostics;
  mainDirty?: MainDirtyCheckout;
}
function automaticTools(
  root: string,
  person: TurnPerson | undefined,
  allowed: () => boolean,
  base: MergeTools,
  authority: MergeAuthority | undefined,
  signal: AbortSignal | undefined,
  state: MergeState,
  delegated: boolean,
  holdFile: string,
  observeDirty?: ObserveDirtyMain,
): MergeTools {
  const guard = protectionGuard(root, person, () => allowed() && !signal?.aborted, base);
  const canPublish = () => allowed() && !signal?.aborted && effectiveLevel(root) === 'auto';
  const judge = async () => {
    if (authority && (!(await authority.refresh()) || !authority.current()))
      throw new AutoAsk(autoT('auto.artifact'));
    if (!canPublish()) throw new AutoAsk(autoT('auto.failed'));
  };
  const beforeDelegate = async (cwd: string, refs: string[]) => {
    await guard(cwd, refs);
    await judge();
  };
  const beforePublish = async (cwd: string, refs: string[]) => {
    try {
      await beforeDelegate(cwd, refs);
    } catch (error) {
      state.refusal = error as Error;
      throw error;
    }
  };
  return {
    signal,
    git: base.git,
    onDirtyMain: (path, offset, head, paths) => {
      state.mainDirty = { path, offset, head, paths };
      observeDirty?.(state.mainDirty, holdFile);
    },
    ...(delegated
      ? { beforeDelegate }
      : {
          localAutomatic: {
            subject: mergeSubject,
            beforePublish,
            publish: async (head, action) =>
              (await publishAutomatic(holdFile, head, canPublish, action)) ?? undefined,
          },
        }),
    check: async (cwd, id, _report, measurements) => {
      try {
        await guard(cwd);
        const check = async (path: string, change: string) => {
          const run = await runMergeCheck(root, path, change, base.check, measurements);
          state.diagnostics = run.diagnostics;
          return run.state === 'passed';
        };
        return (await withCheckSnapshots(cwd, id, check)) === true && allowed();
      } catch (error) {
        state.refusal = error as Error;
        return false;
      }
    },
  };
}

function mergeSubject(change: string, title?: string): string {
  const line = title?.replace(/[\s\p{Cc}]+/gu, ' ').trim();
  if (!line) return autoT('auto.mergeSubjectId', { change });
  const chars = Array.from(line);
  const titleLine = chars.length <= 100 ? line : `${chars.slice(0, 99).join('').trimEnd()}…`;
  return autoT('auto.mergeSubject', { change, title: titleLine });
}

function protectionGuard(
  root: string,
  person: TurnPerson | undefined,
  allowed: () => boolean,
  base: MergeTools,
) {
  return async (cwd: string, refs?: string[]) => {
    if (!allowed() || effectiveLevel(root) !== 'auto') throw new AutoAsk(autoT('auto.failed'));
    autoPerson(root, person, 'build');
    const comparison = refs ?? [`${await mainCommit(root, base.git)}...HEAD`];
    const paths = await base.git(cwd, ['diff', '--name-only', '--no-renames', '-z', ...comparison]);
    const files = paths.split('\0').filter(Boolean);
    await autoProtection(root, files, base.git);
    await protectAutoLinks(root, cwd, comparison[1] ?? 'HEAD', files, base.git);
  };
}

async function requireUnmerged(
  root: string,
  change: string,
  git: MergeGit,
  guard: ReturnType<typeof protectionGuard>,
) {
  try {
    const { tree, offset } = await context(root, change, git);
    const ref = `refs/heads/${tree.branch}`;
    const main = await mainCommit(tree.path, git);
    const tip = (await git(tree.path, ['show-ref', '--verify', '--hash', ref])).trim();
    const common = (await git(tree.path, ['merge-base', main, tip])).trim();
    await guard(tree.path, [common, tip]);
    if (common !== tip) return;

    const count = (await unsavedPaths(tree.path, offset, git)).length;
    if (count) throw new AutoAsk(autoT('auto.unsaved', { count }));
    const base = await recordedBase(tree.path, ref, main, git);
    if (!base) throw new AutoAsk(autoT('auto.nothingNew'));
    throw new AutoAsk(autoT(tip === base ? 'auto.noSavedWork' : 'auto.alreadyMerged'));
  } catch (error) {
    if (error instanceof AutoAsk) throw error;
    throw new AutoAsk(autoT('auto.failed'));
  }
}

async function recordedBase(path: string, ref: string, main: string, git: MergeGit) {
  const history = (await git(path, ['reflog', 'show', '--format=%H %gs', ref])).trim().split('\n');
  const created = /^([0-9a-f]+) branch: Created from /.exec(history.pop() ?? '')?.[1];
  if (!created) return;
  // A Studio catch-up can fast-forward an empty change to a newer main commit.
  let base = created;
  let mainLine: Set<string> | undefined;
  for (const entry of history.reverse()) {
    const next = /^([0-9a-f]+) merge \1: Fast-forward$/.exec(entry.trim())?.[1];
    if (!next) break;
    mainLine ??= new Set(
      (await git(path, ['rev-list', '--first-parent', `${created}..${main}`])).split(/\s+/),
    );
    if (!mainLine.has(next)) break;
    base = next;
  }
  return base;
}
