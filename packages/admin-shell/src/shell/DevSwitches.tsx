// The top bar's development switches.
import { useT } from '@buffcore/i18n/react';
import { usePrefs } from '../admin-context.ts';
import { Select } from '../components/Select.tsx';

/** The builder's switches, in development only: theme and language (pseudo-locales included). */
export function DevSwitches() {
  const t = useT();
  const prefs = usePrefs();
  // Each language in its own words (an endonym), so anyone can find theirs.
  const languageLabel = (tag: string) =>
    tag === 'en-XA'
      ? t('admin.dev.pseudoLong')
      : tag === 'ar-XB'
        ? t('admin.dev.pseudoRtl')
        : (new Intl.DisplayNames([tag], { type: 'language' }).of(tag) ?? tag);
  const themeLabel = (key: string, fallback: string) => {
    const label = t(`admin.themes.${key}`);
    return label === `admin.themes.${key}` ? fallback : label;
  };
  return (
    <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
      <Select
        label={t('admin.dev.theme')}
        labelHidden
        size="sm"
        value={prefs.theme.key}
        onChange={prefs.setTheme}
        options={prefs.themes.map((th) => ({ value: th.key, label: themeLabel(th.key, th.label) }))}
      />
      <Select
        label={t('admin.dev.language')}
        labelHidden
        size="sm"
        value={prefs.locale}
        onChange={prefs.setLocale}
        options={prefs.locales.map((l) => ({ value: l, label: languageLabel(l) }))}
      />
    </div>
  );
}
