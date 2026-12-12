// What the editor's actions do, apart from the screen: publish, schedule and a request first finish
// the save and name the draft just saved, or say why there is none; "Done." only after the call
// worked. Preview opens its tab on the click (so a popup blocker lets it), then fills it.
import type { Settled } from './useDraft.ts';

export interface Outcome {
  notice?: string;
  /** Why nothing was sent: no saved draft to name. */
  problem?: string;
  /** The call's refusal or failure. */
  error?: unknown;
}

export interface ActionWords {
  done: string;
  saveFailed: string;
  nothingSaved: string;
  staleFirst: string;
}

type Saved = Extract<Settled, { ok: true }>;

/** Why a settled draft can't be named, in the person's words. */
export const why = (settled: Exclude<Settled, { ok: true }>, words: ActionWords) =>
  settled.reason === 'unsaved'
    ? words.nothingSaved
    : settled.reason === 'stale'
      ? words.staleFirst
      : words.saveFailed;

/** Finish the save, then run the action on the draft saved; what to show after. */
export async function act(
  settle: () => Promise<Settled>,
  run: (at: { versionId: string; revision: string }, itemId: string) => Promise<unknown>,
  words: ActionWords,
): Promise<Outcome> {
  try {
    const settled = await settle();
    if (!settled.ok) return { problem: why(settled, words) };
    const { itemId, versionId, revision } = settled as Saved;
    await run({ versionId, revision }, itemId);
    return { notice: words.done };
  } catch (error) {
    return { error };
  }
}

interface Tab {
  close(): void;
  location: { href: string };
  opener: unknown;
}

/**
 * Preview: the tab opens now (on the click), then shows the saved draft's page as a file the
 * console made (it runs no script); closed again when there is nothing saved to show.
 */
export async function preview(
  open: () => Tab | null,
  settle: () => Promise<Settled>,
  load: (itemId: string) => Promise<{ html: string }>,
  words: ActionWords,
  makeUrl: (html: string) => string = (html) =>
    URL.createObjectURL(new Blob([html], { type: 'text/html' })),
): Promise<Outcome> {
  const tab = open();
  if (tab) tab.opener = null;
  try {
    const settled = await settle();
    if (!settled.ok) {
      tab?.close();
      return { problem: why(settled, words) };
    }
    const { html } = await load(settled.itemId);
    if (tab) tab.location.href = makeUrl(html);
    return {};
  } catch (error) {
    tab?.close();
    return { error };
  }
}
