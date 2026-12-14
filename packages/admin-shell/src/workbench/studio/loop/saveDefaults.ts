// One press saves a step (Approve): list the step's default files with the server's fingerprint of
// that list, then commit exactly that list. The same two calls the autopilot makes; the server
// refuses the commit when the files changed between them, so nothing unseen is saved.
import type { SaveResult, SaveStep, StudioActions } from '../../app/actions.ts';

export type DefaultSave = { ok: true; commit?: string } | { ok: false; detail?: string };

export async function saveDefaults(
  actions: Pick<StudioActions, 'save'>,
  step: SaveStep,
): Promise<DefaultSave> {
  const listed: SaveResult = await actions.save(step);
  // Nothing left to save: the step is already in the history.
  if (listed.ok) return { ok: true, commit: listed.commit };
  if (!listed.fingerprint || !listed.preview) return { ok: false, detail: listed.detail };
  if (!listed.preview.length) return { ok: true };
  const saved = await actions.save(step, listed.fingerprint, listed.preview);
  return saved.ok ? { ok: true, commit: saved.commit } : { ok: false, detail: saved.detail };
}
