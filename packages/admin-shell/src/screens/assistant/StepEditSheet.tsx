// One step being edited before the plan is approved: its input in words, when it runs, or taking
// it out. Addressing and recipients are not edited here. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { Select } from '../../components/Select.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { bodyText, captionText } from '../../components/styles.ts';
import { TextArea } from '../../components/TextArea.tsx';
import { TextField } from '../../components/TextField.tsx';
import { useFormat } from '../../hooks.ts';
import type { PlanStep } from './types.ts';

export interface StepEditSheetProps {
  step: PlanStep;
  /** The input as edited, by field key. */
  values: Readonly<Record<string, string>>;
  /** `now`, or an ISO time from `whenChoices`. */
  when: string;
  /** The times the operator may pick, ISO. */
  whenChoices: readonly string[];
  onValue: (key: string, value: string) => void;
  onWhen: (value: string) => void;
  atValue?: string;
  onAt?: (value: string) => void;
  error?: string;
  onSave: () => void;
  onRemove: () => void;
  onClose: () => void;
}

export function StepEditSheet(props: StepEditSheetProps) {
  const t = useT();
  return (
    <Sheet
      title={t('admin.assistant.edit.title', { action: props.step.action })}
      onClose={props.onClose}
      footer={<Footer {...props} />}
    >
      {props.error && <Banner tone="error" title={props.error} />}
      <Fields {...props} />
      <Advanced {...props} />
      <Schedule {...props} />
      {props.step.reach?.people !== undefined && (
        <span style={{ ...bodyText, color: 'var(--text-muted)' }}>
          {t(
            props.step.reach.listed
              ? 'admin.assistant.listedRecipients'
              : 'admin.assistant.edit.reach',
            {
              count: props.step.reach.people,
              channel: props.step.reach.channel,
            },
          )}
        </span>
      )}
      <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
        {t('admin.assistant.edit.help')}
      </span>
    </Sheet>
  );
}

function Footer({ onRemove, onClose, onSave }: StepEditSheetProps) {
  const t = useT();
  return (
    <>
      <Button variant="ghost" icon="trash-2" onClick={onRemove}>
        {t('admin.assistant.edit.remove')}
      </Button>
      <Button variant="secondary" onClick={onClose}>
        {t('admin.common.cancel')}
      </Button>
      <Button onClick={onSave}>{t('admin.assistant.edit.save')}</Button>
    </>
  );
}

function Fields({ step, values, onValue }: StepEditSheetProps) {
  const t = useT();
  return (
    <>
      {step.fields
        .filter((x) => x.key !== 'recipients' && x.kind !== 'json')
        .map((x) =>
          x.kind === 'boolean' ? (
            <Select
              key={x.key}
              label={x.label}
              value={values[x.key] ?? x.value}
              options={[
                { value: 'true', label: t('admin.assistant.yes') },
                { value: 'false', label: t('admin.assistant.no') },
              ]}
              onChange={(v) => onValue(x.key, v)}
            />
          ) : x.long ? (
            <TextArea
              key={x.key}
              label={x.label}
              value={values[x.key] ?? x.value}
              onChange={(v) => onValue(x.key, v)}
              rows={5}
            />
          ) : (
            <TextField
              type={x.kind === 'number' ? 'number' : 'text'}
              key={x.key}
              label={x.label}
              value={values[x.key] ?? x.value}
              onChange={(v) => onValue(x.key, v)}
            />
          ),
        )}
    </>
  );
}

function Schedule(props: StepEditSheetProps) {
  const t = useT();
  const f = useFormat();
  const options = [
    { value: 'now', label: t('admin.assistant.when.now') },
    ...props.whenChoices.map((at) => ({ value: at, label: f.dateTime(at) })),
  ];
  return (
    <>
      <Select
        label={t('admin.assistant.edit.when')}
        value={props.when}
        options={options}
        onChange={props.onWhen}
      />
      {props.onAt && (
        <TextField
          type="text"
          label={t('admin.assistant.edit.at')}
          value={props.atValue ?? ''}
          onChange={props.onAt}
        />
      )}
    </>
  );
}

function Advanced({ step, values, onValue }: StepEditSheetProps) {
  const t = useT();
  const fields = step.fields.filter((f) => f.kind === 'json' && f.key !== 'recipients');
  if (!step.input && !fields.length) return null;
  return (
    <details>
      <summary>{t('admin.assistant.advanced')}</summary>
      {fields.map((f) => (
        <TextArea
          key={f.key}
          label={f.label}
          value={values[f.key] ?? f.value}
          onChange={(v) => onValue(f.key, v)}
          mono
          rows={5}
        />
      ))}
      {step.input && (
        <TextArea
          label={t('admin.assistant.rawInput')}
          value={JSON.stringify(step.input, null, 2)}
          disabled
          mono
          rows={8}
        />
      )}
    </details>
  );
}
