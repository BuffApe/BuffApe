// The draft as the editor keeps it: saved a moment after each change, naming the draft and
// revision it started from (CT5), so a save after someone else's is refused (`draft_stale`) and
// says so rather than overwriting it. A new record is created at its first save with a title and
// a path, and the same editor goes on with it. A save that fails is tried again, waiting longer
// each time, at most five times, and never a create (a lost reply must not make two records):
// then Retry. A pending save is sent once more as the editor closes, and nothing after. Publish, schedule and a request
// first finish the save, then name what was saved, or say why there is nothing to name.

import type { ContentRecordDetail, SavedBlock } from '@buffcore/contracts/content';
import type { Client } from '@buffcore/sdk';
import { useEffect, useRef, useState } from 'react';
import * as c from '../../access/contract.ts';
import { codeOf } from './refusals.ts';

export interface DraftContent {
  title: string;
  path: string;
  body: SavedBlock[];
}

export type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

/** What a publish, schedule or request may name: the saved draft, or why there is none. */
export type Settled =
  | { ok: true; itemId: string; versionId: string; revision: string }
  | { ok: false; reason: 'unsaved' | 'failed' | 'stale' };

export const WAIT_MS = 800;
/** A failed save is tried again after 1, 2, 4… seconds, at most this long apart. */
export const RETRY_MAX_MS = 30_000;
export const retryDelay = (attempt: number) => Math.min(RETRY_MAX_MS, 1000 * 2 ** attempt);
/** Tries after the first failure before the editor stops and shows Retry. */
export const RETRY_TIMES = 5;

/**
 * Whether a block is saved yet: an image waiting for its file, and a heading with no words, stay
 * in the editor but are left out, so the rest of the draft still saves.
 */
const ready = (b: SavedBlock) =>
  b.type === 'image'
    ? typeof b.settings.uploadId === 'string'
    : b.type !== 'heading' || String(b.settings.text ?? '').trim() !== '';

/** What is saved of the body. */
export const savable = (body: readonly SavedBlock[]): SavedBlock[] => body.filter(ready);

/** A saved block's place in the editor (a refusal names saved places), or -1. */
export function editorIndex(body: readonly SavedBlock[], saved: number): number {
  let seen = -1;
  return body.findIndex((b) => ready(b) && ++seen === saved);
}

/** An editor block's place in the save, or -1 when it isn't saved yet. */
export function savedIndex(body: readonly SavedBlock[], at: number): number {
  const block = body[at];
  return block && ready(block) ? body.slice(0, at).filter(ready).length : -1;
}

/** Whether a failed save is worth trying again: the network or the server, not a refusal. */
const retryable = (error: unknown) => {
  const status = (error as { status?: number } | null)?.status;
  return status === undefined || status >= 500;
};

export function useDraft(
  api: Pick<Client, 'call'>,
  record: ContentRecordDetail | null,
  create: { kind: string; locale: string; path: string } | null,
  onCreated: (itemId: string) => void,
  /** Each saved draft as the server returned it, to keep the record's read up to date. */
  onSaved: (saved: ContentRecordDetail) => void = () => {},
) {
  const at = useRef({
    itemId: record?.itemId ?? null,
    versionId: record?.draftVersionId ?? null,
    revision: record?.revision ?? null,
  });
  const [content, setContent] = useState<DraftContent>({
    title: record?.content.title ?? '',
    path: record?.content.path ?? create?.path ?? '',
    body: record?.content.body ?? [],
  });
  const [savedAt, setSavedAt] = useState<string | null>(record?.updatedAt ?? null);
  const [state, setState] = useState<SaveState>('idle');
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<unknown>();
  const [detail, setDetail] = useState(record);
  const dirty = useRef(false);
  const isStale = useRef(false);
  const running = useRef<Promise<void> | null>(null);
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  const attempts = useRef(0);
  const latest = useRef(content);
  latest.current = content;
  const created = useRef(onCreated);
  created.current = onCreated;
  const savedHook = useRef(onSaved);
  savedHook.current = onSaved;
  const closed = useRef(false);

  const send = async (now: DraftContent) => {
    const { itemId, versionId, revision } = at.current;
    const saved = itemId
      ? await api.call(c.updateRecord, {
          params: { itemId },
          body: { baseVersionId: versionId, revision, content: now },
        })
      : await api.call(c.createRecord, {
          body: {
            kind: create?.kind ?? '',
            locale: create?.locale ?? 'en',
            content: { ...now, fields: {} },
          },
        });
    at.current = {
      itemId: saved.itemId,
      versionId: saved.draftVersionId,
      revision: saved.revision,
    };
    attempts.current = 0;
    setDetail(saved);
    setSavedAt(new Date().toISOString());
    setError(undefined);
    setState('saved');
    savedHook.current(saved);
    if (!itemId) created.current(saved.itemId);
  };

  const failed = (e: unknown) => {
    setError(e);
    setState('failed');
    if (codeOf(e) === 'draft_stale') {
      isStale.current = true;
      setStale(true);
      return;
    }
    dirty.current = true;
    const again = at.current.itemId && !closed.current && attempts.current < RETRY_TIMES;
    if (again && retryable(e)) {
      clearTimeout(waiting.current);
      waiting.current = setTimeout(() => void save(), retryDelay(attempts.current++));
    }
  };

  const save = async (): Promise<void> => {
    while (running.current) await running.current;
    if (!dirty.current || isStale.current) return;
    const now = { ...latest.current, body: savable(latest.current.body) };
    if (!at.current.itemId && (!now.title.trim() || !now.path.startsWith('/'))) return;
    clearTimeout(waiting.current);
    dirty.current = false;
    setState('saving');
    const work = send(now).catch(failed);
    running.current = work;
    try {
      await work;
    } finally {
      running.current = null;
    }
  };

  /** Save now whatever waits: before leaving, and before a publish names the draft. */
  const flush = () => save();

  // A moment after the last change, the draft is saved.
  // biome-ignore lint/correctness/useExhaustiveDependencies: saves on each change of the content
  useEffect(() => {
    if (!dirty.current) return;
    clearTimeout(waiting.current);
    waiting.current = setTimeout(() => void save(), WAIT_MS);
  }, [content]);

  // Leaving the editor sends what waits; closing the tab with it unsent asks first.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, for the editor's life
  useEffect(() => {
    closed.current = false;
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty.current || running.current) event.preventDefault();
    };
    globalThis.addEventListener?.('beforeunload', warn);
    return () => {
      globalThis.removeEventListener?.('beforeunload', warn);
      // One last try with what waits; a failure then is not tried again.
      closed.current = true;
      clearTimeout(waiting.current);
      void flush();
    };
  }, []);

  const change = (patch: Partial<DraftContent>) => {
    dirty.current = true;
    setContent((prev) => ({ ...prev, ...patch }));
  };

  /** Try a failed save again now. */
  const retry = () => {
    attempts.current = 0;
    return save();
  };

  /** Finish the save, then the draft a publish, schedule or request names, or why there is none. */
  const settle = async (): Promise<Settled> => {
    await flush();
    const { itemId, versionId, revision } = at.current;
    if (isStale.current) return { ok: false, reason: 'stale' };
    if (!itemId || !versionId || !revision) return { ok: false, reason: 'unsaved' };
    if (dirty.current) return { ok: false, reason: 'failed' };
    return { ok: true, itemId, versionId, revision };
  };

  return {
    content,
    change,
    savedAt,
    state,
    saving: state === 'saving',
    stale,
    error,
    detail,
    settle,
    flush,
    retry,
  };
}
