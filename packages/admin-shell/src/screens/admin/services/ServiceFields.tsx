// A service's settings: plain fields as inputs; a secret shown only as set or not, with Replace
// (or Set) opening an empty input whose value replaces the stored one on save. Never its value.
// A field the service makes itself (web push's keys) says so until it is made. A field with choices
// (SMTP's security) is a select, each choice labelled `<label>.<value>`.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { Select } from '../../../components/Select.tsx';
import { SettingRow } from '../../../components/SettingRow.tsx';
import { TextField } from '../../../components/TextField.tsx';
import type { ServiceFieldRow } from './types.ts';

export interface ServiceFieldsProps {
  fields: readonly ServiceFieldRow[];
  /** Values typed but not saved, by field key: plain fields and new secrets. */
  edits: Readonly<Record<string, string>>;
  /** The secret fields with an input open for a new value. */
  replacing: readonly string[];
  onField: (key: string, value: string) => void;
  onReplace: (key: string) => void;
  /** Closes a secret's input, keeping the stored value. */
  onKeep: (key: string) => void;
}

function SecretField({
  field,
  onReplace,
}: {
  field: ServiceFieldRow;
  onReplace: (key: string) => void;
}) {
  const t = useT();
  const name = t(field.label);
  return (
    <SettingRow
      label={name}
      help={t(
        field.set
          ? 'admin.services.secret.setHelp'
          : field.generated
            ? 'admin.services.generated'
            : 'admin.services.secret.notSetHelp',
      )}
    >
      {field.set ? (
        <Badge tone="neutral" icon="lock">
          {t('admin.services.secret.set')}
        </Badge>
      ) : (
        <Badge>{t('admin.services.secret.notSet')}</Badge>
      )}
      <Button
        size="sm"
        variant="secondary"
        icon={field.set ? 'refresh-cw' : 'plus'}
        aria-label={t(
          field.set ? 'admin.services.secret.replaceNamed' : 'admin.services.secret.addNamed',
          { field: name },
        )}
        onClick={() => onReplace(field.key)}
      >
        {t(field.set ? 'admin.services.secret.replace' : 'admin.services.secret.add')}
      </Button>
    </SettingRow>
  );
}

export function ServiceFields({
  fields,
  edits,
  replacing,
  onField,
  onReplace,
  onKeep,
}: ServiceFieldsProps) {
  const t = useT();
  const optional = (f: ServiceFieldRow) =>
    f.generated && !f.set
      ? t('admin.services.generated')
      : f.optional
        ? t('admin.services.optional')
        : undefined;
  return (
    <Panel title={t('admin.services.settings')}>
      {fields.map((f) => {
        if (f.choices && !f.secret) {
          const value = edits[f.key] ?? f.value ?? '';
          // Nothing chosen yet: a first entry says so, and choosing it again clears the field.
          const none = { value: '', label: t('admin.services.choose') };
          const options = f.choices.map((c) => ({ value: c, label: t(`${f.label}.${c}`) }));
          return (
            <Select
              key={f.key}
              label={t(f.label)}
              value={value}
              options={value && f.choices.includes(value) ? options : [none, ...options]}
              help={optional(f)}
              onChange={(v) => onField(f.key, v)}
            />
          );
        }
        if (!f.secret) {
          return (
            <TextField
              key={f.key}
              label={t(f.label)}
              value={edits[f.key] ?? f.value ?? ''}
              help={optional(f)}
              mono
              onChange={(v) => onField(f.key, v)}
            />
          );
        }
        if (!replacing.includes(f.key)) {
          return <SecretField key={f.key} field={f} onReplace={onReplace} />;
        }
        return (
          <div
            key={f.key}
            style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'flex-start' }}
          >
            <TextField
              label={t(f.label)}
              type="password"
              autoComplete="off"
              value={edits[f.key] ?? ''}
              help={f.set ? t('admin.services.secret.newHelp') : optional(f)}
              mono
              onChange={(v) => onField(f.key, v)}
              style={{ flex: 1 }}
            />
            {f.set && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onKeep(f.key)}
                style={{ marginBlockStart: 'var(--space-6)' }}
              >
                {t('admin.services.secret.keep')}
              </Button>
            )}
          </div>
        );
      })}
    </Panel>
  );
}
