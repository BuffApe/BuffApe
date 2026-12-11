import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { markBuiltBodySchema, type Viewer } from '@buffcore/contracts/workbench';
import { effectiveLevel } from '../agents-file.ts';
import { VersionRefusal } from '../prototype/versions.ts';
import { autoDeclarations } from './autopilot-declarations.ts';
import { AutoAsk } from './autopilot-person.ts';
import { autoProtection } from './autopilot-protection.ts';
import { forgetStudioWrite, noteStudioWrite, studioExpected } from './chat/acp-hold.ts';
import { requestRefusal } from './host.ts';
import { HostSaveRefusal, type SaveSource } from './host-save.ts';
import { factsChanged, mergeEvent } from './merge-events.ts';
import { afterLevel } from './merge-withdraw.ts';
import type { UiRoute } from './routes.ts';
import { reviewedStep, type SaveBody, saveBody } from './save-body.ts';
import { saveBuildCompletion } from './save-build-completion.ts';
import { saveChangeStep } from './save-change-step.ts';
import { commitFiles, type SaveOptions } from './save-commit.ts';
import { failure } from './save-failure.ts';
import { changedFiles, saveSelection } from './save-files.ts';
import { approvalGit, type Git, gitFor } from './save-git.ts';
import { type AutomaticSave, absentRef, guard } from './save-guard.ts';
import { linkedSaveReply } from './save-linked-snapshot.ts';
import { t } from './save-messages.ts';
import { savePathReason } from './save-paths.ts';
import { SaveRefusal } from './save-protection.ts';
import { prepareRecord } from './save-record.ts';

export { planningSaveFiles } from './save-files.ts';

function commitStep(
  root: string,
  git: Git,
  body: SaveBody,
  head: string,
  files: string[],
  automatic?: AutomaticSave,
  options: SaveOptions = {},
) {
  return commitFiles(
    root,
    git,
    body,
    head,
    files,
    () =>
      guard(
        root,
        git,
        automatic,
        ['level', 'prototype-approval', 'places-approval'].includes(body.step),
      ),
    options,
  );
}

async function saveStep(
  root: string,
  git: Git,
  body: SaveBody,
  automatic?: AutomaticSave,
  options: SaveOptions = {},
) {
  try {
    const refusal = await guard(root, git, automatic, body.step === 'level');
    if (refusal) return { ok: false, detail: refusal };
    const authorized = await options.prepare?.(git);
    if (authorized) options = { ...options, authorized };
    const head = (await git(['rev-parse', '--verify', 'HEAD']).catch(absentRef)).trim();
    const changed = await changedFiles(git, head);
    const requested = 'files' in body ? body.files : undefined;
    const reason = await savePathReason(root, requested ?? []);
    if (reason) return { ok: false, detail: reason };
    const reviewed = reviewedStep(body.step);
    const { candidates, kinds, earlierSnapshots, files, other } = await saveSelection(
      root,
      git,
      head,
      changed,
      body,
      !!automatic,
    );
    if (automatic) {
      const prefix = (await git(['rev-parse', '--show-prefix'])).trim();
      await autoProtection(
        root,
        files.map((file) => `${prefix}${file}`),
      );
      // Read on the exact tree the save commits, never a working file that can change after.
      options = { ...options, review: (base, tree) => autoDeclarations(root, base, tree, files) };
    }
    const result =
      files.length || (reviewed && (changed.length || ('fingerprint' in body && body.fingerprint)))
        ? await commitStep(root, git, body, head, files, automatic, options)
        : { ok: true, files: [], detail: t('ui.save.empty') };
    // `detail` is the save's own reason; each client words the files outside it from `other`.
    return { ...result, ...(reviewed ? { candidates, kinds, earlierSnapshots } : {}), other };
  } catch (error) {
    if (error instanceof HostSaveRefusal) return error.result();
    if (error instanceof VersionRefusal) return { ok: false, detail: error.message };
    if (error instanceof SaveRefusal || (automatic && error instanceof AutoAsk))
      return { ok: false, detail: error.message };
    return failure(error);
  }
}

/** A person-only build action, registered only in the studio, never as an MCP tool. */
const saving = new Set<string>();
export async function withStudioSave<T>(root: string, save: () => Promise<T>) {
  if (saving.has(root)) return { ok: false as const, detail: t('ui.save.busy') };
  saving.add(root);
  try {
    return await save();
  } finally {
    saving.delete(root);
    // The unsaved files the studio holds are from before this save.
    factsChanged('unsaved');
  }
}

export async function studioSave(
  root: string,
  body: SaveBody,
  viewer?: Viewer,
  automatic?: AutomaticSave,
  /** `write`: the working file's change, made inside the save lock, so a busy save makes none. */
  { write, ...options }: SaveOptions & { write?: () => Promise<void> } = {},
) {
  return withStudioSave(root, async () => {
    await write?.();
    const result =
      body.step === 'build' && body.change
        ? body.files || body.fingerprint
          ? { ok: false, detail: t('ui.save.exact') }
          : await saveChangeStep(root, body.change, viewer, automatic, options)
        : await saveStep(
            root,
            gitFor(root, viewer, !!automatic || body.step === 'level'),
            body,
            automatic,
            options,
          );
    if (body.step === 'level') factsChanged('levels');
    // Automatic saves already wake parked work when their turn finishes.
    if (!automatic && result.ok) {
      if (body.step === 'level' && effectiveLevel(root) !== 'auto') {
        mergeEvent('level', root);
        await afterLevel(root);
      }
      mergeEvent('save', root);
    }
    return result;
  });
}

/** Save through the isolated index; restore a refused approval only if HEAD does not hold it. */
export async function savePrototypeApproval<T>(
  root: string,
  change: string,
  approve: (write?: boolean) => T,
  by: string,
  agent?: string,
  source?: SaveSource,
): Promise<T> {
  return saveApprovalRecord(root, `prototype/versions/${change}.json`, approve, by, agent, source);
}

/** The same isolated commit for a person's prototype or places approval. */
export async function saveApprovalRecord<T>(
  root: string,
  file: `prototype/versions/${string}.json` | 'plan/places.json',
  approve: (write?: boolean, committed?: string) => T | Promise<T>,
  by: string,
  agent?: string,
  source?: SaveSource,
  beforePublish?: () => unknown,
): Promise<T> {
  if (saving.has(root)) throw new VersionRefusal(t('ui.save.busy'));
  saving.add(root);
  const step = file === 'plan/places.json' ? 'places-approval' : 'prototype-approval';
  let before: Buffer | undefined;
  let expected: ReturnType<typeof studioExpected>;
  let saved = false;
  let preparedBytes = false;
  try {
    const git = await approvalGit(root, by);
    const refusal = await guard(root, git, undefined, true);
    if (refusal) throw new VersionRefusal(refusal);
    const head = (await git(['rev-parse', '--verify', 'HEAD'])).trim();
    if (agent !== undefined) {
      const prefix = (await git(['rev-parse', '--show-prefix'])).trim();
      await autoProtection(root, [`${prefix}${file}`]);
    }
    // What an open ACP turn's check expects there, before this save records its own write.
    expected = studioExpected(root, join(root, file));
    const prepared = await prepareRecord(root, file, approve, source, step, beforePublish, head);
    const { record, approved, authorized } = prepared;
    before = prepared.before;
    preparedBytes = true;
    if (
      step === 'places-approval' &&
      (await git(['show', `HEAD:./${file}`]).catch(() => undefined)) === approved
    ) {
      saved = true;
      return record;
    }
    const result = await commitStep(root, git, { step }, head, [file], undefined, {
      approval: { file, record: approved },
      authorized,
      source,
    });
    saved = (await git(['show', `HEAD:./${file}`]).catch(() => undefined)) === approved;
    // Only a plain saved reply returns success; every other result keeps its refusal.
    if (!result.ok || !('commit' in result)) throw new VersionRefusal(result.detail);
    if (!saved) throw new VersionRefusal(t('ui.save.exact'));
    return record;
  } catch (error) {
    if (error instanceof VersionRefusal) throw error;
    throw new VersionRefusal(error instanceof AutoAsk ? error.message : failure(error).detail);
  } finally {
    try {
      if (!saved && preparedBytes) {
        // Back as the turn's check expects it; not known: as it was, left to the check.
        const bytes = expected && expected !== 'unknown' ? expected.bytes : before;
        if (expected === 'unknown') forgetStudioWrite(root, join(root, file));
        else noteStudioWrite(join(root, file), bytes);
        if (bytes) await writeFile(join(root, file), bytes);
        else await rm(join(root, file), { force: true });
      }
    } finally {
      saving.delete(root);
      factsChanged('unsaved');
      if (saved) mergeEvent('save', root);
    }
  }
}

export function saveRoute(root: string): UiRoute {
  const route: UiRoute = {
    method: 'POST',
    path: '/api/save',
    right: 'build',
    handle: async (request) => {
      const { body, identity, hosted, level } = request;
      // A paged proposal may contain thousands of paths; keep the request bounded, as Git is.
      const input = await body(4 * 1024 * 1024);
      const completion = markBuiltBodySchema.safeParse(input);
      if (completion.success) {
        const refused = requestRefusal({ ...route, own: true, origin: true }, request);
        if (refused) return refused;
        const result = await withStudioSave(root, () =>
          saveBuildCompletion(root, completion.data, request),
        );
        return { status: 200, body: result };
      }
      const parsed = saveBody.safeParse(input);
      if (!parsed.success)
        return { status: 400, body: { ok: false, detail: t('ui.save.invalid') } };
      const linked = await linkedSaveReply(
        root,
        parsed.data,
        (save) => withStudioSave(root, save),
        hosted ? identity?.viewer : undefined,
        { source: request, control: level },
      );
      if (linked) return { status: 200, body: linked };
      const result = await studioSave(
        root,
        parsed.data,
        hosted ? identity?.viewer : undefined,
        undefined,
        { source: request, control: level },
      );
      // Expected refusals are action results: the studio's shared transport preserves 200 bodies.
      return { status: 200, body: result };
    },
  };
  return route;
}

/** The files a save's preview names, when it names them. */
export function saveFiles(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((file) => typeof file === 'string');
}
