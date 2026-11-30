// The sheets on Admin › API keys: a new API key (a name, roles the Owner holds, how long it lasts),
// a new gateway key (a name and how long), and registering an MCP client (a name and where it
// returns after sign-in). Controlled: the container keeps the draft; Continue asks first.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { fieldLabel } from '../../../components/field.tsx';
import { Select } from '../../../components/Select.tsx';
import { SettingRow } from '../../../components/SettingRow.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { Switch } from '../../../components/Switch.tsx';
import { captionText } from '../../../components/styles.ts';
import { TextArea } from '../../../components/TextArea.tsx';
import { TextField } from '../../../components/TextField.tsx';
import { useRoleLabel } from '../../../hooks.ts';

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;

/** How long a key lasts: 90 days by default, a year at most. */
export const KEY_DAYS = ['30', '90', '180', '365'] as const;

export interface KeyDraft {
  name: string;
  roles: readonly string[];
  days: (typeof KEY_DAYS)[number];
}

export interface NewKeySheetProps {
  kind: 'api' | 'gateway';
  draft: KeyDraft;
  onDraft: (draft: KeyDraft) => void;
  /** The roles the Owner holds: an API key carries some of them. */
  roles: readonly string[];
  onContinue: () => void;
  onClose: () => void;
}

export function NewKeySheet({
  kind,
  draft,
  onDraft,
  roles,
  onContinue,
  onClose,
}: NewKeySheetProps) {
  const t = useT();
  const role = useRoleLabel();
  const ready = draft.name.trim() !== '' && (kind === 'gateway' || draft.roles.length > 0);
  const toggle = (r: string, on: boolean) =>
    onDraft({ ...draft, roles: on ? [...draft.roles, r] : draft.roles.filter((x) => x !== r) });
  return (
    <Sheet
      title={t(`admin.connect.new.${kind}`)}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('admin.common.cancel')}
          </Button>
          <Button onClick={onContinue} disabled={!ready}>
            {t('admin.connect.sheet.continue')}
          </Button>
        </>
      }
    >
      <span style={caption}>{t(`admin.connect.sheet.about.${kind}`)}</span>
      <TextField
        label={t('admin.connect.sheet.name')}
        value={draft.name}
        onChange={(name) => onDraft({ ...draft, name })}
        help={t('admin.connect.sheet.nameHelp')}
        maxLength={60}
      />
      {kind === 'api' && (
        <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
          <legend style={{ ...fieldLabel, padding: 0 }}>{t('admin.connect.sheet.roles')}</legend>
          {roles.map((r, i) => (
            <SettingRow key={r} label={role(r)} first={i === 0}>
              <Switch
                label={role(r)}
                on={draft.roles.includes(r)}
                onChange={(on) => toggle(r, on)}
              />
            </SettingRow>
          ))}
          <span style={caption}>{t('admin.connect.sheet.rolesHelp')}</span>
        </fieldset>
      )}
      <Select
        label={t('admin.connect.sheet.lasts')}
        value={draft.days}
        options={KEY_DAYS.map((d) => ({
          value: d,
          label: t('admin.connect.sheet.days', { count: Number(d) }),
        }))}
        onChange={(days) => onDraft({ ...draft, days: days as KeyDraft['days'] })}
      />
    </Sheet>
  );
}

export interface ClientDraft {
  name: string;
  /** One URL a line. */
  redirects: string;
  /** Whom it acts for; asked only with `user-door` on. */
  audience?: 'operators' | 'members';
}

export interface RegisterClientSheetProps {
  draft: ClientDraft;
  onDraft: (draft: ClientDraft) => void;
  onContinue: () => void;
  onClose: () => void;
  /** With `user-door` on: ask whether it acts for staff or for members. */
  audiences?: boolean;
}

export function RegisterClientSheet({
  draft,
  onDraft,
  onContinue,
  onClose,
  audiences = false,
}: RegisterClientSheetProps) {
  const t = useT();
  const ready = draft.name.trim() !== '' && draft.redirects.trim() !== '';
  return (
    <Sheet
      title={t('admin.connect.new.clients')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('admin.common.cancel')}
          </Button>
          <Button onClick={onContinue} disabled={!ready}>
            {t('admin.connect.sheet.continue')}
          </Button>
        </>
      }
    >
      <span style={caption}>{t('admin.connect.sheet.about.clients')}</span>
      <TextField
        label={t('admin.connect.sheet.clientName')}
        value={draft.name}
        onChange={(name) => onDraft({ ...draft, name })}
        help={t('admin.connect.sheet.clientNameHelp')}
        maxLength={60}
      />
      <TextArea
        label={t('admin.connect.sheet.redirects')}
        value={draft.redirects}
        onChange={(redirects) => onDraft({ ...draft, redirects })}
        help={t('admin.connect.sheet.redirectsHelp')}
        rows={3}
        mono
        spellCheck={false}
      />
      {audiences ? (
        <Select
          label={t('admin.connect.sheet.audience')}
          value={draft.audience ?? 'operators'}
          options={(['operators', 'members'] as const).map((value) => ({
            value,
            label: t(`admin.connect.sheet.audience.${value}`),
          }))}
          onChange={(audience) =>
            onDraft({ ...draft, audience: audience as NonNullable<ClientDraft['audience']> })
          }
          help={t('admin.connect.sheet.audienceHelp')}
        />
      ) : null}
    </Sheet>
  );
}
