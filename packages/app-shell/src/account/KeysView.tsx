import { useLocale, useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import {
  ActionBar,
  Banner,
  Button,
  Chip,
  face,
  OptionList,
  SettingRow,
  Sheet,
  Text,
  TextField,
  useTextDir,
} from '@buffcore/ui';
import { Text as NativeText, View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { ago } from './DevicesView.tsx';
import { AccountFrame, type Asking, AskSheet, useDate } from './parts.tsx';

/** How long a key works: 90 days by default, a year at most. */
export const KEY_DAYS = ['30', '90', '180', '365'] as const;

/** An API key the member made for their own account. A revoked key is not listed. */
export interface MemberKey {
  id: string;
  name: string;
  /** Its start, the only part kept: "bk_7Fq2". */
  prefix: string;
  expiresAt: string;
  /** Null when it has never been used. */
  lastUsedAt: string | null;
}

/** The sheet that makes a key, controlled: the container keeps the draft. */
export interface NewKeyDraft {
  name: string;
  days: (typeof KEY_DAYS)[number];
  onName: (name: string) => void;
  onDays: (days: (typeof KEY_DAYS)[number]) => void;
  onMake: () => void;
  onClose: () => void;
  busy?: boolean;
  failed?: boolean;
}

/** A key just made: shown this once. */
export interface KeyOnce {
  name: string;
  secret: string;
  expiresAt: string;
  onCopy: () => void;
  copied?: boolean;
  onDone: () => void;
}

export interface KeysViewProps {
  /** The account these keys act in, by name. */
  accountName: string;
  keys: readonly MemberKey[];
  onNew: () => void;
  /** Ask before revoking this one. */
  onRevoke: (id: string) => void;
  /** Present while asking "Revoke …?" (the key stops working on yes). */
  revoking?: Asking & { id: string };
  /** Present while the "Make a key" sheet is open. */
  draft?: NewKeyDraft;
  /** Present while a new key is shown. */
  once?: KeyOnce;
  onBack: () => void;
  /** The time "last used 2 hours ago" counts from; now by default. */
  now?: number;
}

/** The API keys a member made for their own account: the list, making one, shown once, revoking. */
export function KeysView(props: KeysViewProps) {
  const { accountName, keys, onNew, onRevoke, revoking, draft, once, onBack } = props;
  const { now = Date.now() } = props;
  const t = useT();
  const { locale } = useLocale();
  const date = useDate();
  const textDir = useTextDir();
  const asked = keys.find((k) => k.id === revoking?.id);
  const expired = (k: MemberKey) => Date.parse(k.expiresAt) <= now;
  return (
    <AccountFrame
      title={t('shell.account.keys.title')}
      onBack={onBack}
      actionBar={
        <ActionBar
          primary={
            <Button icon="plus" onPress={onNew}>
              {t('shell.account.keys.new')}
            </Button>
          }
        />
      }
    >
      <Text {...textDir}>{t('shell.account.keys.intro', { account: accountName })}</Text>
      <Text variant="body-sm" color="text-muted" {...textDir}>
        {t('shell.account.keys.human')}
      </Text>
      {once ? <KeyShownOnce once={once} /> : null}
      {keys.length === 0 ? (
        <Text color="text-muted" {...textDir}>
          {t('shell.account.keys.empty')}
        </Text>
      ) : (
        <View>
          {keys.map((k, i) => (
            <SettingRow
              key={k.id}
              first={i === 0}
              icon="lock"
              label={k.name}
              help={[
                t('shell.account.keys.starts', { prefix: k.prefix }),
                expired(k)
                  ? t('shell.account.keys.expired', { date: date(k.expiresAt) })
                  : t('shell.account.keys.expires', { date: date(k.expiresAt) }),
                k.lastUsedAt
                  ? t('shell.account.keys.lastUsed', { when: ago(locale, k.lastUsedAt, now) })
                  : t('shell.account.keys.neverUsed'),
              ].join(' · ')}
            >
              {expired(k) ? (
                <Chip size="sm" tone="attention" icon="clock">
                  {t('shell.account.keys.expiredChip')}
                </Chip>
              ) : null}
              <Button size="sm" variant="secondary" onPress={() => onRevoke(k.id)}>
                {t('shell.account.keys.revoke')}
              </Button>
            </SettingRow>
          ))}
        </View>
      )}
      {draft ? <NewKeySheet draft={draft} /> : null}
      {revoking && asked ? (
        <AskSheet
          title={t('shell.account.keys.ask', { name: asked.name })}
          confirm={t('shell.account.keys.revoke')}
          asking={revoking}
        >
          <Text {...textDir}>{t('shell.account.keys.askStops')}</Text>
          <Text color="text-muted" {...textDir}>
            {t('shell.account.keys.askKept')}
          </Text>
        </AskSheet>
      ) : null}
    </AccountFrame>
  );
}

function NewKeySheet({ draft }: { draft: NewKeyDraft }) {
  const t = useT();
  const textDir = useTextDir();
  const busy = draft.busy ?? false;
  return (
    <Sheet
      title={t('shell.account.keys.sheet')}
      onClose={draft.onClose}
      closeLabel={t('shell.account.keep')}
      closeButton={false}
      width={420}
      footer={
        <>
          <Button variant="ghost" onPress={draft.onClose} disabled={busy}>
            {t('shell.account.keep')}
          </Button>
          <Button onPress={draft.onMake} loading={busy} disabled={!draft.name.trim()}>
            {t('shell.account.keys.make')}
          </Button>
        </>
      }
    >
      <View style={styles.sheet}>
        {draft.failed ? <Banner tone="attention">{t('shell.account.tryAgain')}</Banner> : null}
        <TextField
          label={t('shell.account.keys.name')}
          help={t('shell.account.keys.nameHelp')}
          value={draft.name}
          onChange={draft.onName}
          autoFocus
        />
        <Text variant="label" {...textDir}>
          {t('shell.account.keys.lasts')}
        </Text>
        <OptionList
          label={t('shell.account.keys.lasts')}
          options={KEY_DAYS.map((d) => ({
            id: d,
            label: t('shell.account.keys.days', { count: Number(d) }),
          }))}
          selected={draft.days}
          onSelect={(d) => draft.onDays(d as (typeof KEY_DAYS)[number])}
          columns={2}
        />
      </View>
    </Sheet>
  );
}

/** A key just made, with a way to copy it; after Done only its start is kept. */
function KeyShownOnce({ once }: { once: KeyOnce }) {
  const t = useT();
  const date = useDate();
  const textDir = useTextDir();
  return (
    <View style={styles.once}>
      <Text variant="title" {...textDir}>
        {t('shell.account.keys.onceTitle', { name: once.name })}
      </Text>
      <NativeText style={styles.secret} selectable>
        {once.secret}
      </NativeText>
      <Banner tone="attention">{t('shell.account.keys.onceHelp')}</Banner>
      <Text variant="body-sm" color="text-muted" {...textDir}>
        {t('shell.account.keys.onceUse', { date: date(once.expiresAt) })}
      </Text>
      <View style={styles.row}>
        <Button variant="secondary" icon={once.copied ? 'check' : 'copy'} onPress={once.onCopy}>
          {once.copied ? t('shell.account.keys.copied') : t('shell.account.keys.copy')}
        </Button>
        <Button variant="ghost" onPress={once.onDone}>
          {t('shell.account.keys.done')}
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  sheet: { gap: theme.space['space-3'] },
  once: {
    gap: theme.space['space-3'],
    padding: theme.space['space-4'],
    borderRadius: theme.radius['radius-panel'],
    backgroundColor: theme.color['surface-sunken'],
    borderWidth: theme.border['border-width-hairline'],
    borderColor: theme.color['border-hairline'],
  },
  secret: {
    color: theme.color['text-strong'],
    fontFamily: face(theme.font.mono),
    fontSize: theme.fontSize['font-size-body-sm'],
    lineHeight: theme.lineHeight['line-height-body-sm'],
  },
  row: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: theme.space['space-2'] },
}));
