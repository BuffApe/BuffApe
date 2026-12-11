import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import type { Level } from '../studio/types.ts';
import type { StudioActions } from './actions.ts';

export interface LevelChoice {
  /** The selected level; absent when nothing the viewer may read says which one. */
  proposed?: Level;
  committed?: Level;
  effective?: Level;
  status: 'unknown' | 'unsaved' | 'pending' | 'saved' | 'refused' | 'partial';
  /** The server's own words for a refused or partial save, shown beside its status. */
  detail?: string;
  /** How many changed files outside this save the server named beside that answer. */
  other?: number;
  /** The save threw or its reply could not be read: it may have landed all the same. */
  unconfirmed?: boolean;
  /** Host-owned settings place and the commit supplying the saved level. */
  where?: string;
  commit?: string;
  /** "Never ask" is in effect (Autopilot only); `onNeverAsk` turns it on or off, with the right. */
  neverAsk?: boolean;
  onNeverAsk?: (on: boolean) => void;
}

export const LevelChoiceContext = createContext<LevelChoice | null>(null);

/** A host shows saved facts, never this page's pending or refused selection. */
export function hostLevelChoice(choice: LevelChoice, where: string, commit?: string): LevelChoice {
  return {
    proposed: choice.committed,
    committed: choice.committed,
    effective: choice.effective,
    status: choice.committed === undefined ? 'unknown' : 'saved',
    where,
    commit,
  };
}

/** Display facts only. The server still owns every permission and approval. */
export function useDisplayLevel(fallback?: Level) {
  const choice = useContext(LevelChoiceContext);
  return choice ? choice.effective : fallback;
}

const reason = z.string().trim().min(1).optional().catch(undefined);
// A reply answers when it says ok or gives a refusal; anything else confirms nothing.
const savedChoice = z.object({
  ok: z.boolean().optional(),
  commit: z.string().trim().min(1).optional(),
  detail: reason,
  error: reason,
  other: z.array(z.string()).optional().catch(undefined),
});

/**
 * What the server reports: the working copy's level, main's committed level and the level in
 * effect. Each is absent when the viewer may not read it, the server is older or a read failed.
 */
export interface LevelFacts {
  working?: Level;
  committed?: Level;
  effective?: Level;
  /** Never ask, as main holds it beside those levels. */
  neverAsk?: boolean;
}

interface Local {
  session: string;
  proposed: Level;
  /** The Never ask press saved with it, when the save was the switch's. */
  neverAsk?: boolean;
  status: 'pending' | 'refused' | 'partial';
  /** What the server said about the save, when it said anything. */
  detail?: string;
  other?: number;
  unconfirmed?: boolean;
  /**
   * Main's committed level beside a refusal: from the read it first renders with, or, when that read
   * failed, from the last successful one before it.
   */
  base?: Level;
}

/**
 * The saved and in-effect levels are the server's (`committedLevel` and `effectiveLevel` in
 * /api/studio), never worked out here: an older server without them reads as not confirmed.
 * The page can keep the latest level while checking for an answer. A held read cannot settle a
 * new save. This hook keeps only the answer of the last save:
 * in flight, refused or partial, with the server's words. One rule ends it: the next save, or a
 * successful read that shows main moved on from it (a refusal once main holds the choice or leaves
 * the level it held beside the refusal, a partial save once main no longer holds the choice). The
 * working copy and a failed read never end it. The page reads once more before it hands an answer
 * back, so an answer is first seen beside main as the save left it; when that read fails, the
 * refusal is measured from the last level the page read, so a commit in between ends it at the
 * next read. A saved choice is forgotten: the next read says what it did.
 */
export function useLevelChoice(
  facts: LevelFacts,
  save: StudioActions['level'],
  session: string,
  readFailed = false,
) {
  // The page shows a level only from a read that carries both the saved and the in-effect one.
  const known = facts.committed !== undefined && facts.effective !== undefined;
  const working = known ? facts.working : undefined;
  const committed = known ? facts.committed : undefined;
  const effective = known ? facts.effective : undefined;
  const [local, setLocal] = useState<Local>();
  // `committed` is main's level in this session's last successful read.
  const active = useRef<{ session: string; operation: number; busy: boolean; committed?: Level }>({
    session,
    operation: 0,
    busy: false,
  });
  if (active.current.session !== session)
    active.current = { session, operation: active.current.operation + 1, busy: false };
  if (known) active.current.committed = committed;
  useEffect(
    () => () => {
      active.current.operation++;
    },
    [],
  );
  const current = local?.session === session ? local : undefined;
  // Main holds a choice when it has its level and, for the switch's save, its Never ask.
  const holds = (choice: Local) =>
    committed === choice.proposed &&
    (choice.neverAsk === undefined || !!facts.neverAsk === choice.neverAsk);
  // The rule above, read beside main only: a settled answer is dropped, never hidden, so it cannot
  // come back when main moves again. A save in flight always holds.
  const answer = current?.status === 'pending' ? undefined : current;
  const base = answer?.base ?? committed;
  const settled =
    known &&
    !readFailed &&
    answer !== undefined &&
    (answer.status === 'partial' ? !holds(answer) : holds(answer) || committed !== base);
  // A refusal's base is main in this read, or in the last successful read when this one failed.
  if (settled) setLocal(undefined);
  else if (
    answer?.status === 'refused' &&
    answer.base === undefined &&
    active.current.committed !== undefined
  )
    setLocal({ ...answer, base: active.current.committed });
  const own = settled ? undefined : current;
  // Never a guess: with nothing readable there is no selection.
  const proposed = own?.proposed ?? working ?? committed;
  const derived: LevelChoice['status'] = !known
    ? 'unknown'
    : committed === proposed
      ? 'saved'
      : 'unsaved';
  // A partial save's "Level saved" needs main's level to be true, so it waits for a successful read.
  const told = own && (own.status !== 'partial' || holds(own)) ? own : undefined;
  // The switch shows its press while it saves; otherwise what main holds.
  const neverAsk =
    own?.status === 'pending' && own.neverAsk !== undefined
      ? own.neverAsk
      : known && facts.neverAsk;
  const status: LevelChoice['status'] = told?.status ?? derived;
  const detail = told?.detail;
  const other = told?.other;
  const choice: LevelChoice = {
    proposed,
    committed,
    effective,
    status,
    ...(neverAsk && { neverAsk: true }),
    ...(detail && { detail }),
    ...(other && { other }),
    ...(told?.unconfirmed && { unconfirmed: true }),
  };

  /** A level, or Never ask (`neverAsk`, with Autopilot): one save at a time, the rest wait. */
  const choose = async (level: Level, neverAsk?: boolean) => {
    if (active.current.busy) return;
    active.current.busy = true;
    const operation = ++active.current.operation;
    // Retry after a refused switch press saves that press again.
    const again = current?.status === 'refused' && current.proposed === level;
    const pressed = neverAsk ?? (again ? current.neverAsk : undefined);
    const press = pressed === undefined ? {} : { neverAsk: pressed };
    setLocal({ session, proposed: level, status: 'pending', ...press });
    let reply: z.infer<typeof savedChoice> | undefined;
    try {
      const result = savedChoice.safeParse(await save(level, pressed));
      if (result.success && (result.data.ok !== undefined || result.data.error))
        reply = result.data;
    } catch {
      /* No confirmation. */
    }
    const ok = reply?.ok === true;
    // The server's reason words stay whole; the files outside this save are only counted.
    const detail = reply?.detail ?? reply?.error;
    const other = reply?.other ?? [];
    if (operation !== active.current.operation || session !== active.current.session) return;
    active.current.busy = false;
    setLocal(
      ok
        ? undefined
        : {
            session,
            proposed: level,
            ...press,
            status: reply?.commit ? 'partial' : 'refused',
            ...(detail && { detail }),
            ...(other.length && { other: other.length }),
            ...(!reply && { unconfirmed: true }),
          },
    );
  };
  return { choice, choose };
}
