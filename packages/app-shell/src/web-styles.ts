import { StyleSheet, UnistyleDependency } from 'react-native-unistyles';

let nextSheet = 0;
let nextReference = 0;
const references = new WeakMap<object, number>();
const symbols = new Map<symbol, number>();

function referenceKey(value: object): string {
  if (!references.has(value)) references.set(value, ++nextReference);
  return `\0ref:${references.get(value)}`;
}

/** Plain style arguments share rules by value. Opaque values and cycles keep their identity. */
function argumentKey(args: unknown[]): string {
  const seen = new WeakSet<object>();
  function encode(value: unknown): unknown {
    if (typeof value === 'object' && value !== null) {
      const prototype = Object.getPrototypeOf(value);
      const array = Array.isArray(value);
      if (seen.has(value) || (!array && prototype !== Object.prototype && prototype !== null))
        return referenceKey(value);
      const entries = Object.entries(Object.getOwnPropertyDescriptors(value));
      if (Object.getOwnPropertySymbols(value).length || entries.some(([, d]) => !('value' in d)))
        return referenceKey(value);
      seen.add(value);
      return [array ? 'array' : 'object', entries.map(([key, d]) => [key, encode(d.value)])];
    }
    if (typeof value === 'function') return referenceKey(value);
    if (typeof value === 'symbol') {
      if (!symbols.has(value)) symbols.set(value, ++nextReference);
      return `\0symbol:${symbols.get(value)}`;
    }
    if (typeof value === 'string' && value.startsWith('\0')) return `\0${value}`;
    if (
      value === undefined ||
      typeof value === 'bigint' ||
      (typeof value === 'number' && !Number.isFinite(value))
    ) {
      return `\0${typeof value}:${String(value)}`;
    }
    return Object.is(value, -0) ? '\0number:-0' : value;
  }
  return JSON.stringify(args.map(encode));
}

type Style = Record<string, unknown> & {
  variants?: Record<string, Record<string, Style>>;
  compoundVariants?: (Record<string, unknown> & { styles: Style })[];
};
type StyleFunction = (...args: unknown[]) => Style;

/**
 * Unistyles Web shares equal styles and subscribes the rule only to the first style's updates.
 * Equal colors in one mode can diverge in the next. Keep the style's identity in the rule's key.
 * Unistyles includes `unistyles_*` keys in its hash and omits them from the emitted CSS.
 */
function identify(style: Style, slot: string, invocation: string): Style {
  const identified: Style = {
    ...style,
    unistyles_buffcore: {
      [slot]: invocation,
      // In a style array the last writer of a property wins, even when its value matches now.
      properties: Object.fromEntries(Object.keys(style).map((key) => [key, invocation])),
    },
  };
  if (style.variants) {
    identified.variants = Object.fromEntries(
      Object.entries(style.variants).map(([group, choices]) => [
        group,
        Object.fromEntries(
          Object.entries(choices).map(([name, value]) => {
            const variant = `${slot}/variant/${group}/${name}`;
            return [name, identify(value, variant, `${invocation}/${variant}`)];
          }),
        ),
      ]),
    );
  }
  if (style.compoundVariants) {
    identified.compoundVariants = style.compoundVariants.map((condition, index) => {
      const compound = `${slot}/compound/${index}`;
      return {
        ...condition,
        styles: identify(condition.styles, compound, `${invocation}/${compound}`),
      };
    });
  }
  return identified;
}

/** Keep theme-dependent styles current before their first use and distinct after a mode change. */
export function prepareWebStyles(): void {
  const sheetApi = StyleSheet as { create: (sheet: unknown, ...rest: unknown[]) => unknown };
  const create = sheetApi.create;
  sheetApi.create = (sheet, ...rest) => {
    if (typeof sheet !== 'function') return create(sheet, ...rest);
    const id = ++nextSheet;
    return create(
      (...args: unknown[]) => {
        const styles: Record<string, Style | StyleFunction | undefined> = { ...sheet(...args) };
        for (const [key, style] of Object.entries(styles)) {
          if (!style) continue;
          const slot = `${id}/${key}`;
          if (typeof style !== 'function') {
            styles[key] = identify(style, slot, slot);
            continue;
          }
          // The Babel plugin puts dependencies on the result. Mark the function as well so the
          // registry refreshes the stylesheet even if the function has never been called.
          const dynamic = (...params: unknown[]) =>
            identify(style(...params), slot, `${slot}/${argumentKey(params)}`);
          const known = (style as { uni__dependencies?: unknown[] }).uni__dependencies ?? [];
          styles[key] = Object.assign(dynamic, style, {
            uni__dependencies: [...new Set([...known, UnistyleDependency.Theme])],
          });
        }
        return styles;
      },
      ...rest,
    );
  };
}
