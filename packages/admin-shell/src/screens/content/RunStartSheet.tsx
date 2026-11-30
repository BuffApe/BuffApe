// The sheet for starting a run: what to generate, the new set it writes into, its input as JSON
// (checked against the kind's input schema on the server), and the estimate before anything is
// spent. Controlled: the container asks for an estimate when the kind or input changes.
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { Select } from '../../components/Select.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { bodyText, monoText } from '../../components/styles.ts';
import { TextArea } from '../../components/TextArea.tsx';
import { TextField } from '../../components/TextField.tsx';
import { useFormat } from '../../hooks.ts';
import type { RunEstimate, RunKind } from './generation-types.ts';
import { type Kinds, useKindName } from './labels.tsx';
import type { SaveProblem } from './types.ts';

/** What the form holds. */
export interface RunStart {
  kind: string;
  /** The title of the new set the run writes into. */
  title: string;
  /** The kind's input, as JSON text. */
  input: string;
}

export interface RunStartSheetProps {
  /** The kinds a run can generate. */
  runKinds: readonly RunKind[];
  kinds: Kinds;
  value: RunStart;
  onChange: (value: RunStart) => void;
  /** The estimate for this kind and input: null when there is none yet, undefined while asked. */
  estimate: RunEstimate | null | undefined;
  /** Why the server refused the input. */
  problem?: SaveProblem | undefined;
  busy?: boolean;
  onCancel: () => void;
  onSubmit: () => void;
}

/** "About $0.04 and 3 minutes", or why there is no estimate. */
function Estimate({ estimate }: { estimate: RunEstimate | null | undefined }) {
  const t = useT();
  const f = useFormat();
  if (estimate === undefined)
    return <Banner tone="neutral">{t('admin.generation.estimate.asking')}</Banner>;
  if (estimate === null)
    return (
      <Banner tone="neutral" title={t('admin.generation.estimate.noneTitle')}>
        {t('admin.generation.estimate.none')}
      </Banner>
    );
  return (
    <Banner
      tone="info"
      title={t('admin.generation.estimate.title', {
        cost: f.microUsd(estimate.costMicro),
        minutes: Math.max(1, Math.round(estimate.seconds / 60)),
      })}
    >
      {t('admin.generation.estimate.basis', { calls: estimate.calls })}
    </Banner>
  );
}

export function RunStartSheet({
  runKinds,
  kinds,
  value,
  onChange,
  estimate,
  problem,
  busy = false,
  onCancel,
  onSubmit,
}: RunStartSheetProps) {
  const t = useT();
  const kindName = useKindName(kinds);
  const purpose = runKinds.find((k) => k.kind === value.kind)?.purpose;
  const valid = value.kind !== '' && value.title.trim() !== '' && value.input.trim() !== '';
  const set = (part: Partial<RunStart>) => onChange({ ...value, ...part });
  return (
    <Sheet
      title={t('admin.generation.start.title')}
      onClose={onCancel}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            {t('admin.common.cancel')}
          </Button>
          <Button icon="sparkles" disabled={!valid} loading={busy} onClick={onSubmit}>
            {t('admin.generation.start.ok')}
          </Button>
        </>
      }
    >
      <span style={bodyText}>{t('admin.generation.start.help')}</span>
      <Select
        label={t('admin.content.field.kind')}
        value={value.kind}
        onChange={(kind) => set({ kind })}
        options={runKinds.map((k) => ({ value: k.kind, label: kindName(k.kind) }))}
        help={
          purpose && (
            <>
              {t('admin.generation.start.purpose')}{' '}
              <span translate="no" style={monoText}>
                {purpose}
              </span>
            </>
          )
        }
      />
      <TextField
        label={t('admin.generation.start.set')}
        help={t('admin.generation.start.setHelp')}
        value={value.title}
        onChange={(title) => set({ title })}
        maxLength={120}
      />
      <TextArea
        label={t('admin.generation.start.input')}
        help={t('admin.generation.start.inputHelp')}
        value={value.input}
        onChange={(input) => set({ input })}
        rows={6}
        mono
        spellCheck={false}
        error={
          problem && (
            <>
              {problem.message}
              {problem.issues?.map((i) => (
                <span key={i.path} style={{ display: 'block' }}>
                  <span translate="no" style={monoText}>
                    {i.path}
                  </span>
                  : {i.message}
                </span>
              ))}
            </>
          )
        }
      />
      <Estimate estimate={estimate} />
    </Sheet>
  );
}
