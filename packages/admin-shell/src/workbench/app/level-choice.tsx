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
const savedChoice = z.object({
  ok: z.boolean(),
  commit: z.string().trim().min(1).optional(),
  detail: reason,
  error: reason,
});

/**
 * What the server reports: the working copy's level, main's committed level and the level in
 * effect. Each is absent when the viewer may not read it, the server is older or a read failed.
 */
export interface LevelFacts {
  working?: Level;
  committed?: Level;
  effective?: Level;
}

interface Local {
  session: string;
  proposed: Level;
  status: 'pending' | 'refused' | 'partial';
  /** What the server said about the save, when it said anything. */
  detail?: string;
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
  // The rule above, read beside main only: a settled answer is dropped, never hidden, so it cannot
  // come back when main moves again. A save in flight always holds.
  const answer = current?.status === 'pending' ? undefined : current;
  const base = answer?.base ?? committed;
  const settled =
    known &&
    !readFailed &&
    answer !== undefined &&
    (answer.status === 'partial'
      ? committed !== answer.proposed
      : committed === answer.proposed || committed !== base);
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
  const told = own && (own.status !== 'partial' || committed === own.proposed) ? own : undefined;
  const status: LevelChoice['status'] = told?.status ?? derived;
  const detail = told?.detail;
  const choice: LevelChoice = { proposed, committed, effective, status, ...(detail && { detail }) };

  const choose = async (level: Level) => {
    if (active.current.busy) return;
    active.current.busy = true;
    const operation = ++active.current.operation;
    setLocal({ session, proposed: level, status: 'pending' });
    let ok = false;
    let withCommit = false;
    let detail: string | undefined;
    try {
      const result = savedChoice.safeParse(await save(level));
      ok = result.success && result.data.ok;
      withCommit = result.success && !!result.data.commit;
      detail = result.success ? (result.data.detail ?? result.data.error) : undefined;
    } catch {
      /* No confirmation. */
    }
    if (operation !== active.current.operation || session !== active.current.session) return;
    active.current.busy = false;
    setLocal(
      ok
        ? undefined
        : {
            session,
            proposed: level,
            status: withCommit ? 'partial' : 'refused',
            ...(detail && { detail }),
          },
    );
  };
  return { choice, choose };
}
