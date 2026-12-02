import type { StudioState } from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import { useRef, useState } from 'react';
import type { SaveResult, StudioActions } from '../../app/actions.ts';
import { stepState } from './step-state.ts';
import { refusal } from './useDesignApproval.ts';
import { type ReviewedSave, useReviewedSave } from './useReviewedSave.ts';

export interface RecordResult {
  recorded?: boolean;
  /** A known file review follows the same saved/unknown decision as every step. */
  saved?: boolean;
  review?: ReviewedSave;
  snapshot?: () => void;
  busy?: boolean;
  why?: string;
  files?: readonly string[];
  /** Changed files a save left out, in the same collapsed list as the card's. */
  other?: readonly string[];
  preview?: boolean;
  output?: string;
  commit?: string;
}
// The review card lists every saved file; only an empty save needs words.
const savedWords = (result: SaveResult, t: T) =>
  result.files?.length ? '' : t('studio.loop.proto.save.empty');
type Feedback = {
  scope: string;
  other?: readonly string[];
  output?: string;
  showRun?: boolean;
  busy?: boolean;
  submitted?: boolean;
  versions?: number;
  needsSnapshot?: boolean;
};
type SnapshotDoor = { check: () => Promise<boolean>; start: () => void };

/** Both save doors use one reviewed set. Only Record continues to the proof-gated write. */
export function usePrototypeRecord(
  actions: StudioActions,
  change: string,
  run: StudioState['runs'][string] | undefined,
  approving = false,
  versions = 0,
  snapshot?: SnapshotDoor,
) {
  const t = useT();
  const [result, setResult] = useState<Feedback>({ scope: change, showRun: true });
  const intent = useRef({ scope: change, record: false });
  const current = result.scope === change ? result : undefined;
  const saving = useReviewedSave(
    actions,
    'prototype',
    change,
    approving || run?.state === 'running' || !!current?.busy,
    async (saved) => {
      const recording = intent.current.scope === change && intent.current.record;
      const left = { scope: change, other: saved.other };
      setResult({ ...left, busy: true, output: savedWords(saved, t) });
      try {
        const ready = await snapshot?.check();
        if (!recording) return;
        const completed = stepState('prototype', undefined, {
          phase: 'saved',
          files: saved.files ?? [],
          other: saved.other,
          candidates: saved.candidates ?? saving.review?.candidates ?? [],
        });
        if (!completed.saved) return;
        if (snapshot && !ready) {
          setResult({
            ...left,
            output: [savedWords(saved, t), t('studio.loop.snapshot.hold')]
              .filter(Boolean)
              .join('\n'),
          });
          return;
        }
        const answer = await actions.run(`version:${change}`);
        const refused = refusal(answer);
        setResult({
          ...left,
          showRun: !refused,
          submitted: !refused,
          versions,
          needsSnapshot: staleVersionReason(refused),
          output: [savedWords(saved, t), refused].filter(Boolean).join('\n'),
        });
      } finally {
        setResult((value) => (value.scope === change ? { ...value, busy: false } : value));
      }
    },
  );
  const status = stepState('prototype', undefined, saving.review);
  const blocked = approving || run?.state === 'running' || current?.busy;
  return {
    save: async () => {
      if (blocked) return;
      intent.current = { scope: change, record: false };
      setResult({ scope: change });
      await saving.start();
    },
    record: async () => {
      if (blocked) return;
      // Unfinished working files or index recovery need a reload and a fresh save first.
      if (saving.review?.phase === 'recovery') return;
      intent.current = { scope: change, record: true };
      if (status.saved) await saving.start();
      else if (status.review && ['preview', 'changed', 'refused'].includes(status.review.phase)) {
        // The list shown is what Record saves: one click, its fingerprint checked by the server.
        if (status.review.files.length && !status.review.checking) status.review.confirm();
      } else {
        setResult({ scope: change });
        await saving.start();
      }
    },
    reset: () => {
      saving.reset();
      intent.current = { scope: change, record: false };
      setResult({ scope: change, showRun: false });
    },
    result: {
      review: status.review,
      saved: saving.review ? status.saved : undefined,
      recorded: current?.submitted && versions > (current.versions ?? versions),
      why: blockedWhy(status, saving.review, t),
      busy:
        !!current?.busy ||
        ['loading', 'saving'].includes(saving.review?.phase ?? '') ||
        run?.state === 'running',
      snapshot:
        snapshot &&
        (current?.needsSnapshot ||
          (current?.showRun && run?.state === 'failed' && staleVersionReason(run.output)))
          ? snapshot.start
          : undefined,
      output: [current?.output, current?.showRun && run?.output].filter(Boolean).join('\n'),
      other: current?.other,
    },
  };
}

/** Record waits for the file review; say which step the person is on, never a bare disabled. */
function blockedWhy(
  status: ReturnType<typeof stepState<ReviewedSave>>,
  source: ReviewedSave | undefined,
  t: T,
) {
  if (status.blocked) return t('studio.save.protectedChanged');
  if (source?.phase === 'recovery') return t('studio.save.recoveryWhy');
  if (source && !status.saved && !['loading', 'saving'].includes(source.phase))
    return t(status.review ? 'studio.save.reviewWhy' : 'studio.loop.planning.why.save');
}

/** Only the version command's explicit stale-source refusal opens the snapshot action. */
function staleVersionReason(output: string | undefined): boolean {
  let reason = output?.trim() ?? '';
  try {
    const result: unknown = JSON.parse(reason);
    if (
      result &&
      typeof result === 'object' &&
      'error' in result &&
      typeof result.error === 'string'
    )
      reason = result.error;
  } catch {
    /* The runner may expose the server's plain refusal. */
  }
  return /^(?:The snapshot is stale:|La captura est\u00e1 desactualizada:)/u.test(reason);
}
