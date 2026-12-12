// The selected block's settings (P1's settings panel): a heading's level, an image's picture and
// alt text, and for any other block a form made from its settings schema. A refused setting shows
// its message under its field. Move up, move down and remove close the panel.
import { Button, Icon, Panel, Select, TextArea, TextField } from '@buffcore/admin-shell';
import type { SavedBlock } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { bodyText, captionText } from '../parts.tsx';

type Schema = {
  type?: string;
  enum?: unknown[];
  maxLength?: number;
  properties?: object;
  title?: string;
  description?: string;
};

/** A setting's name as people read it: `ctaLabel` or `cta_label` as "Cta label". */
export const humanize = (name: string) => {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** A field's label: the schema's own title or description, else its name made readable. */
export const labelOf = (name: string, spec: Schema) =>
  spec.title ?? spec.description ?? humanize(name);

/** A list or object setting as JSON, kept as typed and checked when the field is left. */
function JsonField(props: {
  label: string;
  value: unknown;
  error: string | undefined;
  onChange: (value: unknown) => void;
}) {
  const t = useT();
  const [text, setText] = useState(() => JSON.stringify(props.value ?? null, null, 2));
  const [bad, setBad] = useState(false);
  const commit = () => {
    try {
      props.onChange(JSON.parse(text));
      setBad(false);
    } catch {
      setBad(true);
    }
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the text area's own blur, seen as it leaves; the wrapper takes no input
    <div onBlur={commit}>
      <TextArea
        label={props.label}
        value={text}
        mono
        error={bad ? t('publish.admin.settings.jsonInvalid') : props.error}
        onChange={setText}
      />
    </div>
  );
}

export interface SettingsPanelProps {
  block: SavedBlock;
  label: string;
  /** The block's settings as JSON Schema; null: it has no form. */
  schema: Record<string, unknown> | null;
  /** Problems by setting name, from a refused save or publish. */
  errors: Readonly<Record<string, string>>;
  onChange: (settings: Record<string, unknown>) => void;
  onMove: (step: -1 | 1 | 0) => void;
  onPickImage: () => void;
}

function Field(props: {
  name: string;
  spec: Schema;
  value: unknown;
  error: string | undefined;
  onChange: (value: unknown) => void;
}) {
  const { name, spec, value, error, onChange } = props;
  const label = labelOf(name, spec);
  if (spec.enum)
    return (
      <div style={{ display: 'grid', gap: 'var(--space-2)' }}>
        <Select
          label={label}
          value={String(value ?? '')}
          onChange={(v) => onChange(v)}
          options={[
            ...(spec.enum.includes(value)
              ? []
              : [{ value: String(value ?? ''), label: String(value ?? '') }]),
            ...spec.enum.map((v) => ({ value: String(v), label: String(v) })),
          ]}
        />
        {error && <FieldError text={error} />}
      </div>
    );
  if (spec.type === 'number' || spec.type === 'integer')
    return (
      <TextField
        label={label}
        type="number"
        value={value === undefined ? '' : String(value)}
        onChange={(v) => onChange(v === '' ? undefined : Number(v))}
        error={error}
      />
    );
  if (spec.type === 'boolean')
    return (
      <Select
        label={label}
        value={value ? 'true' : 'false'}
        onChange={(v) => onChange(v === 'true')}
        options={[
          { value: 'true', label: '✓' },
          { value: 'false', label: '—' },
        ]}
      />
    );
  if (spec.type === 'string' && (spec.maxLength ?? 0) <= 300)
    return (
      <TextField label={label} value={String(value ?? '')} onChange={onChange} error={error} />
    );
  if (spec.type === 'string')
    return <TextArea label={label} value={String(value ?? '')} error={error} onChange={onChange} />;
  return <JsonField label={label} value={value} error={error} onChange={onChange} />;
}

function FieldError({ text }: { text: string }) {
  return (
    <span
      role="alert"
      style={{ ...captionText, color: 'var(--error-ink)', display: 'flex', gap: 'var(--space-1)' }}
    >
      <Icon name="circle-alert" size="var(--icon-sm)" />
      {text}
    </span>
  );
}

export function SettingsPanel(props: SettingsPanelProps) {
  const t = useT();
  const { block, errors } = props;
  const s = block.settings;
  const set = (key: string, value: unknown) => props.onChange({ ...s, [key]: value });
  const fields = (props.schema?.properties ?? {}) as Record<string, Schema>;
  let form: React.ReactNode;
  if (block.type === 'paragraph') form = null;
  else if (block.type === 'heading')
    form = (
      <Select
        label={t('publish.admin.settings.level')}
        value={String(s.level ?? 2)}
        onChange={(v) => set('level', Number(v))}
        options={['2', '3', '4'].map((v) => ({ value: v, label: v }))}
      />
    );
  else if (block.type === 'image')
    form = (
      <>
        <Button variant="secondary" icon="layers" onClick={props.onPickImage}>
          {t('publish.admin.settings.image')}
        </Button>
        <TextField
          label={t('publish.admin.media.alt')}
          value={String(s.alt ?? '')}
          onChange={(v) => set('alt', v)}
          help={t('publish.admin.media.altHelp')}
          error={errors.alt}
        />
      </>
    );
  else
    form = Object.keys(fields).length ? (
      Object.entries(fields).map(([name, spec]) => (
        <Field
          key={name}
          name={name}
          spec={spec}
          value={s[name]}
          error={errors[name]}
          onChange={(v) => set(name, v)}
        />
      ))
    ) : (
      <p style={{ ...bodyText, margin: 0 }}>{t('publish.admin.settings.none')}</p>
    );
  return (
    <Panel title={t('publish.admin.settings.title', { block: props.label })}>
      <div style={{ display: 'grid', gap: 'var(--space-4)' }}>
        {form}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <Button variant="secondary" size="sm" icon="chevron-up" onClick={() => props.onMove(-1)}>
            {t('publish.admin.settings.up')}
          </Button>
          <Button variant="secondary" size="sm" icon="chevron-down" onClick={() => props.onMove(1)}>
            {t('publish.admin.settings.down')}
          </Button>
          <Button variant="ghost" size="sm" icon="x" onClick={() => props.onMove(0)}>
            {t('publish.admin.settings.remove')}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

/**
 * The selected block's panel, one per block (by its ID, else its place): text typed in a field and
 * not yet kept never follows the selection to another block.
 */
export function BlockSettings({ at, ...props }: SettingsPanelProps & { at: number }) {
  return <SettingsPanel key={props.block.id ?? `at:${at}`} {...props} />;
}
