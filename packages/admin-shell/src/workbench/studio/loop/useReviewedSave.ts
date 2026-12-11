import { useT } from '@buffcore/i18n/react';
import { useEffect, useRef, useState } from 'react';
import type { SaveResult, SaveStep, StudioActions } from '../../app/actions.ts';

const sameFiles = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((file, index) => file === b[index]);

export interface ReviewedSave {
  step?: SaveStep;
  phase:
    | 'loading'
    | 'preview'
    | 'changed'
    | 'saving'
    | 'refused'
    | 'unknown'
    | 'saved'
    | 'recovery';
  files: readonly string[];
  candidates: readonly string[];
  other?: readonly string[];
  kinds?: SaveResult['kinds'];
  earlierSnapshots?: readonly string[];
  /** The server's fingerprint of the files shown; Save sends it, and only a match commits. */
  fingerprint?: string;
  /** Asking for a changed list's fingerprint; Save waits for it. */
  checking?: boolean;
  commit?: string;
  refusal?: SaveResult['refused'];
  detail?: string;
  /** The changed files left out by the answer that gave `detail`; the view words them under it. */
  leftOut?: readonly string[];
  toggle: (file: string) => void;
  confirm: () => void;
  reload: () => void;
}

/**
 * One click saves (0.8.42): the list loads with the step's files ticked and the server's fingerprint
 * of that list; Save sends it. A changed tick asks for the new list's fingerprint before Save works
 * again. When the files changed since, the server answers with the new list ("changed").
 */
export function useReviewedSave(
  actions: StudioActions,
  step: SaveStep,
  scope: string,
  writing = false,
  onSaved?: (saved: SaveResult) => Promise<void>,
) {
  // `recovered`: a committed save with unfinished working files or index recovery is not confirmed;
  // it lasts until a reload finds nothing
  // left to save, so a refused or failed reload never lets a later empty reply count as saved.
  type Feedback = Partial<ReviewedSave> & { scope: string; visit: object; recovered?: boolean };
  const t = useT();
  const [state, setState] = useState<Feedback>({ scope, visit: {} });
  if (state.scope !== scope) setState({ scope, visit: {} });
  const activeVisit = useRef<object | undefined>(state.visit);
  activeVisit.current = state.visit;
  useEffect(() => {
    activeVisit.current = state.visit;
    return () => {
      activeVisit.current = undefined;
    };
  }, [state.visit]);
  const locked = useRef(false);
  const refreshing = useRef(false);
  const again = useRef(false);
  const selection = useRef<readonly string[]>([]);
  const visit = state.visit;
  const update = (patch: Partial<ReviewedSave> & { recovered?: boolean }) =>
    setState((current) => (current.visit === visit ? { ...current, ...patch } : current));
  // A failed check or save keeps the person's selection to retry; a failed load lists nothing
  // old (a recovered commit keeps its files).
  const failed = (
    detail: string,
    kept?: readonly string[],
    leftOut?: readonly string[],
  ): Partial<ReviewedSave> =>
    kept
      ? { phase: 'preview', fingerprint: undefined, detail, leftOut }
      : {
          phase: 'unknown',
          files: state.recovered ? state.files : [],
          candidates: state.recovered ? state.candidates : [],
          fingerprint: undefined,
          detail,
          leftOut,
        };
  const listed = (answer: SaveResult, phase: ReviewedSave['phase']): Partial<ReviewedSave> => {
    selection.current = answer.preview ?? [];
    return {
      phase,
      files: answer.preview,
      other: answer.other,
      commit: undefined,
      candidates: answer.candidates ?? answer.preview,
      kinds: answer.kinds,
      earlierSnapshots: answer.earlierSnapshots,
      fingerprint: answer.fingerprint,
      refusal: answer.refused,
      detail: undefined,
      leftOut: undefined,
    };
  };
  // A changed tick asks for the fingerprint of the new list. One question at a time: ticks made
  // while one is out ask again with the latest list, and only that answer counts.
  const refresh = async (same: ReviewedSave['phase'] = 'preview') => {
    if (refreshing.current) {
      again.current = true;
      return;
    }
    refreshing.current = true;
    update({ checking: true });
    try {
      let files: readonly string[];
      let answer: SaveResult;
      do {
        again.current = false;
        files = selection.current;
        if (!files.length) return;
        answer =
          step === 'prototype'
            ? await actions.save(step, undefined, files, scope)
            : await actions.save(step, undefined, files);
        if (activeVisit.current !== visit) return;
      } while (again.current);
      if (answer.preview && answer.fingerprint)
        update(listed(answer, sameFiles(answer.preview, files) ? same : 'changed'));
      else update(failed(answer.detail ?? t('studio.save.failed'), files, answer.other));
    } catch {
      update(failed(t('studio.save.failed'), selection.current));
    } finally {
      refreshing.current = false;
      update({ checking: undefined });
    }
  };
  const request = async (confirm = false, files?: readonly string[]) => {
    if (locked.current || refreshing.current || writing) return;
    if (confirm && (!state.fingerprint || !files?.length)) return;
    locked.current = true;
    let recheck = false;
    update({
      phase: confirm ? 'saving' : 'loading',
      detail: undefined,
      leftOut: undefined,
      ...(!confirm && !state.recovered ? { commit: undefined } : {}),
    });
    try {
      const proof = confirm ? state.fingerprint : undefined;
      // Only a prototype save names its change, so main can refuse one that lives in a checkout.
      const answer =
        step === 'prototype'
          ? await actions.save(step, proof, files, scope)
          : await actions.save(step, proof, files);
      if (activeVisit.current !== visit) return;
      if (state.recovered && answer.ok && !answer.commit) {
        // Nothing is left to save after the commit: start over as a fresh page, so Record or
        // approval still needs its own plain saved reply.
        update({
          phase: undefined,
          files: undefined,
          candidates: undefined,
          commit: undefined,
          fingerprint: undefined,
          refusal: undefined,
          detail: undefined,
          leftOut: undefined,
          recovered: undefined,
        });
      } else if (answer.ok || answer.commit) {
        update({
          recovered: answer.ok ? undefined : true,
          phase: answer.ok ? 'saved' : 'recovery',
          files: answer.files ?? [],
          other: answer.other,
          commit: answer.commit,
          detail: answer.ok ? undefined : answer.detail,
          leftOut: answer.ok ? undefined : answer.other,
        });
        if (answer.ok) await onSaved?.(answer);
      } else if (answer.preview && answer.fingerprint) {
        // A check that changed the files hands back the fingerprint Save sent: ask for the new
        // list's own, so the one Save after "changed" can commit it.
        recheck = confirm && !answer.refused && answer.fingerprint === proof;
        update({
          ...listed(answer, answer.refused ? 'refused' : confirm ? 'changed' : 'preview'),
          ...(recheck ? { fingerprint: undefined } : {}),
        });
      } else update(failed(answer.detail ?? t('studio.save.failed'), files, answer.other));
    } catch {
      update(failed(t('studio.save.failed'), files));
    } finally {
      locked.current = false;
    }
    if (recheck) await refresh('changed');
  };
  const current = state.scope === scope ? state : { scope, visit: {} };
  const review: ReviewedSave | undefined = current.phase && {
    step,
    phase: current.phase,
    files: current.files ?? [],
    candidates: current.candidates ?? [],
    other: current.other,
    kinds: current.kinds,
    earlierSnapshots: current.earlierSnapshots,
    fingerprint: current.fingerprint,
    checking: current.checking,
    commit: current.commit,
    refusal: current.refusal,
    detail: current.detail,
    leftOut: current.leftOut,
    toggle: (file) => {
      if (locked.current || writing || current.phase === 'saved') return;
      const ticked = selection.current.includes(file)
        ? selection.current.filter((path) => path !== file)
        : [...selection.current, file];
      // The candidates' order, as the server lists a selection.
      selection.current = (current.candidates ?? ticked).filter((path) => ticked.includes(path));
      update({
        phase: 'preview',
        fingerprint: undefined,
        refusal: undefined,
        files: selection.current,
      });
      void refresh();
    },
    // Without a fingerprint (its question failed), Save asks again first; one already out waits.
    confirm: () => {
      if (current.fingerprint) void request(true, current.files);
      else if (!refreshing.current) void refresh();
    },
    reload: () => {
      void request();
    },
  };
  return {
    review,
    start: () => request(),
    saved: current.phase === 'saved',
    reset: () => {
      activeVisit.current = undefined;
      setState({ scope, visit: {} });
    },
  };
}
