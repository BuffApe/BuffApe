import { updateMe } from '@buffcore/contracts/identity';
import { isRtl, PSEUDO_LOCALES } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { NativeTheme } from '@buffcore/tokens';
import {
  AppFrame,
  Banner,
  Button,
  IconButton,
  type Option,
  OptionList,
  Page,
  SettingRow,
  Text,
  TopBar,
  useTextDir,
} from '@buffcore/ui';
import { type ReactNode, useContext, useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { MeContext, useDisplay, useProfile, useShell } from './context.ts';
import { errorText } from './messages.ts';
import { useReportProblem } from './reports/report-problem.tsx';
import type { Mode } from './themes.ts';

const BASE_MODES: readonly string[] = ['light', 'dark', 'contrast'];

export interface SettingsViewProps {
  languages: readonly Option[];
  locale: string;
  onLocale: (locale: string) => void;
  mode: Mode;
  onMode: (mode: Mode) => void;
  /** The modes to offer besides `system`; a product's extra modes are labeled `shell.settings.mode.<mode>` in its catalog. */
  modes?: readonly string[];
  /** Development only: switch between the product's theme and the starter themes. */
  themes?: readonly Option[];
  theme?: string;
  onTheme?: (key: string) => void;
  /** Who is signed in, on the "Signed in as" line: the member's email, or in profile mode the profile's name. */
  email: string;
  onSignOut: () => void;
  signingOut?: boolean;
  onBack?: () => void;
  /** "Report a problem": opens the report sheet (ReportProblemSheet). */
  onReport?: () => void;
  /** With the user door: "AI clients and keys", the way to the member's own (ClientsView). */
  onAiClients?: () => void;
  error?: string;
  notice?: string;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const textDir = useTextDir();
  return (
    <View style={styles.section}>
      <Text variant="heading-3" {...textDir}>
        {title}
      </Text>
      {children}
    </View>
  );
}

/** Settings, as a view: language (when there are two or more), display mode, (development) theme, and sign-out. */
export function SettingsView({
  languages,
  locale,
  onLocale,
  mode,
  modes = BASE_MODES,
  onMode,
  themes,
  theme,
  onTheme,
  email,
  onSignOut,
  signingOut = false,
  onBack,
  onReport,
  onAiClients,
  error,
  notice,
}: SettingsViewProps) {
  const t = useT();
  return (
    <AppFrame
      topBar={
        <TopBar
          width="narrow"
          title={t('shell.settings.title')}
          leading={
            onBack ? (
              <IconButton icon="arrow-left" label={t('shell.back')} onPress={onBack} />
            ) : null
          }
        />
      }
    >
      <Page width="narrow">
        {error ? <Banner tone="error">{error}</Banner> : null}
        {notice ? <Banner tone="info">{notice}</Banner> : null}
        {languages.length > 1 ? (
          <Section title={t('shell.settings.language')}>
            <OptionList
              label={t('shell.settings.language')}
              options={languages}
              selected={locale}
              onSelect={onLocale}
            />
          </Section>
        ) : null}
        <Section title={t('shell.settings.display')}>
          <OptionList
            label={t('shell.settings.display')}
            options={['system', ...modes].map((id) => ({
              id,
              label: t(`shell.settings.mode.${id}`),
            }))}
            selected={mode}
            onSelect={(id) => onMode(id as Mode)}
          />
        </Section>
        {themes && onTheme ? (
          <Section title={t('shell.settings.theme')}>
            <OptionList
              label={t('shell.settings.theme')}
              options={themes}
              selected={theme}
              onSelect={onTheme}
            />
          </Section>
        ) : null}
        <Section title={t('shell.settings.account')}>
          <SettingRow first label={t('shell.settings.signedInAs', { email })}>
            <Button
              variant="danger"
              size="sm"
              icon="log-out"
              loading={signingOut}
              onPress={onSignOut}
            >
              {t('shell.settings.signOut')}
            </Button>
          </SettingRow>
          {onAiClients ? (
            <SettingRow
              icon="sparkles"
              label={t('shell.settings.aiClients')}
              help={t('shell.settings.aiClientsHelp')}
              onPress={onAiClients}
            />
          ) : null}
          {onReport ? (
            <SettingRow
              icon="message-square-text"
              label={t('shell.reports.open')}
              help={t('shell.reports.openSub')}
              onPress={onReport}
            />
          ) : null}
        </Section>
      </Page>
    </AppFrame>
  );
}

/** A language's own name ("español"), or its name in another language ("Spanish"). */
function languageName(code: string, inLocale: string): string {
  try {
    const name = new Intl.DisplayNames([inLocale], { type: 'language' }).of(code) ?? code;
    return name.charAt(0).toLocaleUpperCase(inLocale) + name.slice(1);
  } catch {
    return code;
  }
}

/**
 * Settings, wired: the language is saved on the person (except pseudo-locales); the mode on the
 * device; "Report a problem" opens its sheet. A product with `push` on passes
 * `signOut={usePush().signOut}`, so signing out removes this phone's token first. In profile mode
 * it is the profile's own: its name on the "Signed in as" line, the language for this device only
 * (a profile can't save the member's), and signing out goes back to the picker. A product with
 * `user-door` on passes `onAiClients`, the row to the member's AI clients and keys (never a
 * profile's).
 */
export function SettingsScreen({
  onBack,
  signOut,
  onAiClients,
}: {
  onBack?: () => void;
  signOut?: () => Promise<void>;
  onAiClients?: () => void;
}) {
  const t = useT();
  const { locale, setLocale } = useLocale();
  const shell = useShell();
  const display = useDisplay();
  // Not useMe(): in profile mode nobody is signed in, and the profile picked is who this is.
  const me = useContext(MeContext);
  const profile = useProfile();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [signingOut, setSigningOut] = useState(false);
  const report = useReportProblem();

  // A product with one language shows no language choice.
  const offered = shell.productLocales.length > 1 ? shell.locales : [];
  const languages = offered.map((code) => {
    const own = languageName(code, code);
    const here = languageName(code, locale);
    return { id: code, label: own, lang: code, ...(here !== own ? { sub: here } : {}) };
  });

  const changeLanguage = async (next: string) => {
    setError(undefined);
    setNotice(undefined);
    const turned = isRtl(next) !== isRtl(locale);
    await setLocale(next);
    // Native apps lay out right to left only after a restart (React Native's I18nManager).
    if (turned && shell.platform !== 'web') setNotice(t('shell.settings.restart'));
    // Pseudo-locales are for development; a preview only reads, so its language stays here.
    // A profile can't change the member's own (`PATCH /v1/me`).
    if (shell.preview || profile || (PSEUDO_LOCALES as readonly string[]).includes(next)) return;
    try {
      await shell.api.call(updateMe, { body: { locale: next } });
    } catch (e) {
      setError(errorText(e, t));
    }
  };

  return (
    <SettingsView
      languages={languages}
      locale={locale}
      onLocale={(next) => void changeLanguage(next)}
      mode={display.mode}
      onMode={display.setMode}
      modes={display.modes}
      {...(shell.dev && display.themes.length > 1
        ? {
            themes: display.themes.map((x) => ({ id: x.key, label: x.label })),
            theme: display.theme,
            onTheme: display.setTheme,
          }
        : {})}
      email={profile?.displayName ?? me?.user.email ?? ''}
      signingOut={signingOut}
      onSignOut={() => {
        setSigningOut(true);
        void (signOut ?? shell.signOut)();
      }}
      onBack={onBack}
      // A preview only reads: it sends no report.
      {...(shell.preview ? {} : { onReport: () => report() })}
      {...(onAiClients && !profile && !shell.preview ? { onAiClients } : {})}
      error={error}
      notice={notice}
    />
  );
}

const styles = StyleSheet.create((theme: NativeTheme) => ({
  section: { gap: theme.space['space-3'] },
}));
