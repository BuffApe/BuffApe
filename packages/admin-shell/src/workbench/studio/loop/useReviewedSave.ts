import { useT } from '@buffcore/i18n/react';
import { useEffect, useRef, useState } from 'react';
import type { SaveResult, SaveStep, StudioActions } from '../../app/actions.ts';

export interface ReviewedSave {
  step?: SaveStep;
  phase:
    | 'loading'
    | 'preview'
    | 'reviewed'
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
  fingerprint?: string;
  reviewed?: string;
  commit?: string;
  refusal?: SaveResult['refused'];
  detail?: string;
  toggle: (file: string) => void;
  review: () => void;
  confirm: () => void;
  reload: () => void;
}

/** A review belongs to one visit. Every confirmation rechecks its selected source on the server. */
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
  const visit = state.visit;
  const update = (patch: Partial<ReviewedSave> & { recovered?: boolean }) =>
    setState((current) => (current.visit === visit ? { ...current, ...patch } : current));
  // A failed review or save keeps the person's selection to retry; a failed load lists nothing
  // old (a recovered commit keeps its files).
  const failed = (detail: string, selection?: readonly string[]): Partial<ReviewedSave> =>
    selection
      ? { phase: 'preview', fingerprint: undefined, reviewed: undefined, detail }
      : {
          phase: 'unknown',
          files: state.recovered ? state.files : [],
          candidates: state.recovered ? state.candidates : [],
          fingerprint: undefined,
          reviewed: undefined,
          detail,
        };
  const request = async (confirm = false, files?: readonly string[]) => {
    if (locked.current || writing) return;
    if (confirm && (!state.reviewed || state.reviewed !== state.fingerprint)) return;
    locked.current = true;
    update({
      phase: confirm ? 'saving' : 'loading',
      detail: undefined,
      ...(!confirm && !state.recovered ? { commit: undefined } : {}),
    });
    try {
      const proof = confirm ? state.reviewed : undefined;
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
          reviewed: undefined,
          refusal: undefined,
          detail: undefined,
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
        });
        if (answer.ok) await onSaved?.(answer);
      } else if (answer.preview && answer.fingerprint) {
        update({
          phase: answer.refused ? 'refused' : confirm ? 'changed' : files ? 'reviewed' : 'preview',
          files: answer.preview,
          other: answer.other,
          commit: undefined,
          candidates: answer.candidates ?? answer.preview,
          kinds: answer.kinds,
          earlierSnapshots: answer.earlierSnapshots,
          fingerprint: answer.fingerprint,
          reviewed: answer.refused || (!confirm && files) ? answer.fingerprint : undefined,
          refusal: answer.refused,
          detail: undefined,
        });
      } else update(failed(answer.detail ?? t('studio.save.failed'), files));
    } catch {
      update(failed(t('studio.save.failed'), files));
    } finally {
      locked.current = false;
    }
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
    reviewed: current.reviewed,
    commit: current.commit,
    refusal: current.refusal,
    detail: current.detail,
    toggle: (file) => {
      if (locked.current || writing || current.phase === 'saved') return;
      update({
        phase: 'preview',
        reviewed: undefined,
        refusal: undefined,
        files: current.files?.includes(file)
          ? current.files.filter((path) => path !== file)
          : [...(current.files ?? []), file],
      });
    },
    review: () => {
      if (current.files?.length) void request(false, current.files);
    },
    confirm: () => {
      void request(true, current.files);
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
