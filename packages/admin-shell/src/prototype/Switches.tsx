// The viewer's switches: the theme, its mode, the language every scene shows in, and the text
// scale of app scenes.
import { useT } from '@buffcore/i18n/react';
import type { Theme } from '@buffcore/tokens';
import { Select } from '../components/Select.tsx';
import { type Look, modeWords, SCALES } from './model.ts';

export interface SwitchesProps {
  look: Look;
  themes: readonly Theme[];
  /** The chosen theme's modes. */
  modes: readonly string[];
  /** The languages to switch between: with fewer than two, no language switch shows. */
  locales: readonly string[];
  /** The scale the app scene shows at; none for an admin scene, which stays at 1. */
  scale: number | undefined;
  onChange: (next: Partial<Look>) => void;
}

export function Switches({ look, themes, modes, locales, scale, onChange }: SwitchesProps) {
  const t = useT();
  // A label from the catalogs when there is one (a product's theme or mode may have none).
  const label = (key: string, fallback: string) => {
    const text = t(key);
    return text === key ? fallback : text;
  };
  // A mode's name: the product's `admin.prototype.mode.<mode>`, else the console's
  // `admin.mode.<mode>` or the app's `shell.settings.mode.<mode>` when a catalog has it, else the
  // key in words.
  const mode = (key: string) => {
    for (const id of [
      `admin.prototype.mode.${key}`,
      `admin.mode.${key}`,
      `shell.settings.mode.${key}`,
    ]) {
      const text = t(id);
      if (text !== id) return text;
    }
    return modeWords(key);
  };
  // Each language in its own words, so anyone can find theirs.
  const language = (tag: string) =>
    tag === 'en-XA'
      ? t('admin.dev.pseudoLong')
      : tag === 'ar-XB'
        ? t('admin.dev.pseudoRtl')
        : (new Intl.DisplayNames([tag], { type: 'language' }).of(tag) ?? tag);
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'flex-end',
        gap: 'var(--space-2)',
        alignItems: 'center',
      }}
    >
      <Select
        label={t('admin.dev.theme')}
        labelHidden
        size="sm"
        value={look.theme}
        onChange={(theme) => onChange({ theme })}
        options={themes.map((th) => ({
          value: th.key,
          label: label(`admin.themes.${th.key}`, th.label),
        }))}
      />
      <Select
        label={t('admin.prototype.mode')}
        labelHidden
        size="sm"
        value={look.mode}
        onChange={(next) => onChange({ mode: next })}
        options={modes.map((m) => ({ value: m, label: mode(m) }))}
      />
      {locales.length > 1 ? (
        <Select
          label={t('admin.dev.language')}
          labelHidden
          size="sm"
          value={look.locale}
          onChange={(locale) => onChange({ locale })}
          options={locales.map((l) => ({ value: l, label: language(l) }))}
        />
      ) : null}
      <Select
        label={t('admin.prototype.scale')}
        labelHidden
        size="sm"
        value={String(scale ?? 1)}
        disabled={scale === undefined}
        onChange={(next) => onChange({ scale: Number(next) })}
        // A scene's own scale is listed too when the menu lacks it.
        options={[...new Set([...SCALES, scale ?? 1])]
          .sort((a, b) => a - b)
          .map((s) => ({
            value: String(s),
            label: t('admin.prototype.scaleOption', { scale: s }),
          }))}
      />
    </div>
  );
}
