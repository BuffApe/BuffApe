// A look the studio's Brand step shows before it is the product's theme: it arrives in the scene
// address's fragment (`#look=…`, never sent to the server) as its change from a starter theme.
import { applyLookChange, type Theme, themes } from '@buffcore/tokens';
import { Platform } from 'react-native';
import { PREVIEW, previewLook } from '../themes.ts';

/** The look in `hash` (`#look=` and the JSON of a `LookChange`), when it names a starter. */
export function lookFromHash(hash: string): Theme | undefined {
  const value = new URLSearchParams(hash.replace(/^#/, '')).get('look');
  if (!value) return;
  try {
    const { base, change } = JSON.parse(value) as { base?: unknown; change?: unknown };
    if (typeof base !== 'string' || !Object.hasOwn(themes, base)) return;
    if (typeof change !== 'object' || change === null || Array.isArray(change)) return;
    return applyLookChange(themes[base as keyof typeof themes], change as Record<string, unknown>);
  } catch {
    return;
  }
}

/** The preview slot's key when this page was asked to draw a look and could; else undefined. */
export function sceneLookKey(): string | undefined {
  if (Platform.OS !== 'web') return;
  const look = lookFromHash(window.location.hash);
  return look && previewLook(look) ? PREVIEW : undefined;
}
