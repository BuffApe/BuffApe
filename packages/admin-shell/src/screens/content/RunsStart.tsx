// Starting a run, read from and written to the generation routes: the kinds a run can generate,
// the estimate for the chosen kind, the sheet, then a dialog that says what the run makes and
// spends. A refused input reopens the sheet with what to fix; a started run opens.
import {
  estimateGenerationRun,
  listGenerationKinds,
  listGenerationRuns,
  startGenerationRun,
} from '@buffcore/contracts/generation';
import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import { ApiCallError } from '@buffcore/sdk';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import type { useConfirm } from '../../components/ConfirmDialog.tsx';
import { ErrorState } from '../../components/states.tsx';
import type { RunEstimate } from './generation-types.ts';
import type { Kinds } from './labels.tsx';
import { type RunStart, RunStartSheet } from './RunStartSheet.tsx';
import { useRunConfirms } from './runConfirms.ts';
import type { SaveProblem } from './types.ts';

/** An input the server refused because it doesn't fit the kind: its sentence and fields. */
function refusal(error: unknown, t: T): SaveProblem | undefined {
  if (!(error instanceof ApiCallError) || error.code !== 'validation_failed') return undefined;
  const issues = error.details?.issues;
  return {
    message: error.text(t),
    ...(Array.isArray(issues) ? { issues: issues as SaveProblem['issues'] } : {}),
  };
}

const EMPTY: RunStart = { kind: '', title: '', input: '{}' };

/**
 * The input as JSON, or nothing when it isn't JSON. Anything but an object is the server's to
 * refuse, with the rest of the kind's checks.
 */
function parseInput(text: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/** "Start a run": `open()` shows the sheet; render `sheet` in the page's overlay. */
export function useRunStart(
  kinds: Kinds,
  confirm: ReturnType<typeof useConfirm>,
  onStarted: (runId: string) => void,
) {
  const t = useT();
  const { api } = useAdmin();
  const words = useRunConfirms();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<RunStart>(EMPTY);
  const [problem, setProblem] = useState<SaveProblem>();
  const runKinds = useRoute(api, listGenerationKinds, {}, { enabled: open });
  const kind = form.kind || runKinds.data?.items[0]?.kind || '';
  const estimate = useRoute(
    api,
    estimateGenerationRun,
    { query: { kind } },
    { enabled: open && kind !== '' },
  );
  const start = useAction(api, startGenerationRun, [listGenerationRuns.path]);
  // An estimate that can't be read is none: the run's cost still shows as it works.
  const shown: RunEstimate | null | undefined = estimate.error
    ? null
    : estimate.data
      ? estimate.data.estimate && {
          costMicro: estimate.data.estimate.costMicroUsd,
          seconds: estimate.data.estimate.seconds,
          calls: estimate.data.estimate.calls,
        }
      : undefined;

  const submit = () => {
    const input = parseInput(form.input);
    if (input === undefined) return setProblem({ message: t('admin.content.edit.notJson') });
    const title = form.title.trim();
    setProblem(undefined);
    setOpen(false);
    confirm.ask({
      ...words.start(title, shown),
      run: async () => {
        try {
          const run = await start.mutateAsync({ body: { kind, title, input } });
          setForm(EMPTY);
          onStarted(run.id);
        } catch (error) {
          const refused = refusal(error, t);
          if (!refused) throw error;
          setProblem(refused);
          setOpen(true);
        }
      },
    });
  };

  const sheet = open ? (
    runKinds.error ? (
      <ErrorState error={runKinds.error} onRetry={() => void runKinds.refetch()} />
    ) : (
      <RunStartSheet
        runKinds={runKinds.data?.items ?? []}
        kinds={kinds}
        value={{ ...form, kind }}
        onChange={(next) => {
          setForm(next);
          setProblem(undefined);
        }}
        estimate={shown}
        problem={problem}
        busy={start.isPending}
        onCancel={() => setOpen(false)}
        onSubmit={submit}
      />
    )
  ) : null;

  return { open: () => setOpen(true), sheet };
}
