import type { MergePreview } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useEffect, useRef, useState } from 'react';
import { Switch } from '../../components/Switch.tsx';
import { MergePreviewPanel } from '../studio/work/MergePreview.tsx';
import type { StudioActions } from './actions.ts';

export function WorkMerge({
  change,
  revision,
  read,
  merge,
  withdraw,
}: {
  change: string;
  revision: string;
  read: NonNullable<StudioActions['previewMerge']>;
  merge?: StudioActions['merge'];
  withdraw?: StudioActions['withdrawMerge'];
}) {
  const [shown, show] = useState<{ revision: string; preview: MergePreview | null }>();
  const [merging, setMerging] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void read(change, controller.signal).then((result) => {
      if (!controller.signal.aborted) show({ revision, preview: result ?? null });
    });
    return () => controller.abort();
  }, [change, read, revision]);

  const confirm = async () => {
    setMerging(true);
    try {
      await merge?.(change);
    } finally {
      setMerging(false);
    }
  };
  const end = async () => {
    setMerging(true);
    try {
      await withdraw?.(change);
    } finally {
      setMerging(false);
    }
  };
  return (
    <MergePreviewPanel
      preview={shown?.preview}
      stale={shown !== undefined && shown.revision !== revision}
      merging={merging}
      onMerge={merge && confirm}
      onWithdraw={withdraw && end}
    />
  );
}

/**
 * The switch takes the server's answer at once. The answer holds until a poll shows a different
 * value than the one it replaced: an older poll that still says the old value cannot flip it back.
 */
export function MergeHold({ held, save }: { held: boolean; save?: StudioActions['holdMerges'] }) {
  const t = useT();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [answer, setAnswer] = useState<{ held: boolean; over: boolean }>();
  // The poll's value now: the POST's answer is judged against it when it arrives, not against the
  // value at the click (the studio's read after the POST may have moved it already).
  const latest = useRef(held);
  latest.current = held;
  // A poll that shows another value than the one the answer replaced is newer: it takes over.
  useEffect(() => {
    setAnswer((kept) => (kept && kept.over === held ? kept : undefined));
  }, [held]);
  const toggle = async (next: boolean) => {
    setPending(true);
    setFailed(false);
    try {
      const reply = (await save?.(next)) as { held?: unknown } | undefined;
      if (typeof reply?.held === 'boolean') setAnswer({ held: reply.held, over: latest.current });
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };
  return (
    <>
      <Switch
        touchTarget
        label={t('studio.work.merge.hold')}
        on={answer && answer.over === held ? answer.held : held}
        disabled={!save || pending}
        onChange={toggle}
      />
      {failed && <p role="alert">{t('studio.work.merge.holdFailed')}</p>}
    </>
  );
}
