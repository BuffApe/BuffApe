// What a host's theme may hold, value by value, before any of it reaches the page's <style>.
// `checkTheme` checks a theme's colors and contrast; this checks the shape of every other value
// against a narrow grammar per kind, so host text can only ever be a token value, never CSS.
import { modes, numberTokens, type Theme } from '@buffcore/tokens';
import { studioT } from './studio-messages.ts';

/** The studio's own set-aside checks: the only ones a host's theme may carry. */
const STUDIO_ALLOWANCES = new Set(['control-edges', 'status-words']);
const MODES = new Set<string>(modes);

const NAME = /^[a-z][a-z0-9-]*$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const NUM = String.raw`(?:\d+|\d*\.\d+)`;
const LENGTH = new RegExp(`^-?${NUM}(?:px|em|rem|%)?$`);
const PART = String.raw`\s*${NUM}%?\s*`;
const RGB = new RegExp(
  String.raw`^rgba?\((?:${PART},${PART},${PART}(?:,${PART})?|\s*${NUM}%?\s+${NUM}%?\s+${NUM}%?\s*(?:/${PART})?)\)$`,
);
const SHADOW_TOKEN =
  /\s*(rgba?\([^()]*\)|#[0-9a-fA-F]{3,8}|inset|-?(?:\d+|\d*\.\d+)(?:px|em|rem)?|,)\s*/y;
const FAMILY = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,63}$/u;
const KEY = /^[A-Za-z0-9_-]{1,64}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** `none`, or comma-separated shadows made of lengths, #colors, rgb()/rgba() and `inset`. */
export function isShadow(value: string): boolean {
  if (value.trim() === 'none') return true;
  SHADOW_TOKEN.lastIndex = 0;
  let segment = 0;
  while (SHADOW_TOKEN.lastIndex < value.length) {
    const match = SHADOW_TOKEN.exec(value);
    if (!match) return false;
    const token = match[1] as string;
    if (token === ',') {
      if (!segment) return false;
      segment = 0;
    } else if (token.startsWith('rgb') && !RGB.test(token)) return false;
    else segment++;
  }
  return segment > 0;
}

const isToken = (value: string) =>
  COLOR.test(value) || LENGTH.test(value) || RGB.test(value) || isShadow(value);

/** Every value of a host's theme that `checkTheme` does not read, checked by kind. */
export function themeValueProblems(theme: Theme): string[] {
  const problems: string[] = [];
  const name = (where: string, key: string) => {
    if (NAME.test(key)) return true;
    problems.push(studioT('ui.theme.name', { where, name: key.slice(0, 40) }));
    return false;
  };
  const byMode = (group: 'color' | 'shadow' | 'tokens', ok: (value: string) => boolean) => {
    const perMode: unknown = theme[group];
    if (perMode === undefined && group === 'tokens') return;
    if (!isRecord(perMode)) return problems.push(studioT('ui.theme.shape'));
    for (const [mode, values] of Object.entries(perMode)) {
      if (!MODES.has(mode)) {
        problems.push(studioT('ui.theme.mode', { mode: mode.slice(0, 40) }));
        continue;
      }
      if (!isRecord(values)) continue;
      for (const [key, value] of Object.entries(values))
        if (name(mode, key) && !(typeof value === 'string' && ok(value)))
          problems.push(studioT(`ui.theme.${group}`, { where: mode, name: key }));
    }
  };
  if (typeof theme.key !== 'string' || !KEY.test(theme.key)) problems.push(studioT('ui.theme.key'));
  if (typeof theme.label !== 'string' || !theme.label.trim() || /[\p{Cc}]/u.test(theme.label))
    problems.push(studioT('ui.theme.label'));
  byMode('color', (value) => COLOR.test(value) || RGB.test(value));
  byMode('shadow', isShadow);
  byMode('tokens', isToken);
  for (const group of Object.keys(numberTokens) as (keyof typeof numberTokens)[]) {
    const values: unknown = theme[group];
    if (!isRecord(values)) {
      problems.push(studioT('ui.theme.shape'));
      continue;
    }
    for (const [key, value] of Object.entries(values))
      if (name(group, key) && !isNumber(value))
        problems.push(studioT('ui.theme.number', { where: group, name: key }));
  }
  if (!isRecord(theme.easing)) problems.push(studioT('ui.theme.shape'));
  else
    for (const [key, value] of Object.entries(theme.easing))
      if (
        name('easing', key) &&
        !(Array.isArray(value) && value.length === 4 && value.every(isNumber))
      )
        problems.push(studioT('ui.theme.easing', { name: key }));
  const font: unknown = theme.font;
  if (!isRecord(font) || !isRecord(font.fallbacks)) problems.push(studioT('ui.theme.shape'));
  else
    for (const [key, faces] of [
      ['display', font.display],
      ['body', font.body],
      ['mono', font.mono],
      ...Object.entries(font.fallbacks).map(([script, face]) => [`fallbacks.${script}`, [face]]),
    ] as [string, unknown][])
      if (
        !Array.isArray(faces) ||
        !faces.length ||
        !faces.every((f) => typeof f === 'string' && FAMILY.test(f))
      )
        problems.push(studioT('ui.theme.font', { name: key }));
  if (
    theme.allow !== undefined &&
    !(Array.isArray(theme.allow) && theme.allow.every((a) => STUDIO_ALLOWANCES.has(a)))
  )
    problems.push(studioT('ui.theme.allow'));
  return problems;
}
