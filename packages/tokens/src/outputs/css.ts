import { cssFontFamily } from '../fonts.ts';
import { type NumberGroup, numberTokens, scripts } from '../semantic.ts';
import type { Theme } from '../theme.ts';

/**
 * A theme as CSS custom properties (`--brand-solid`, `--space-4`, …). Light is the default;
 * `data-mode="dark"` (or any mode) on the root or any element inside it switches that subtree.
 * Without `data-mode`, the device's dark setting applies. Reduced motion sets
 * `--motion-distance` to 0.
 */
export function toCss(theme: Theme, options: { selector?: string } = {}): string {
  const root = options.selector ?? ':root';
  // Reset a mode's optional card fill so it does not inherit one from another mode.
  const cards = Object.values(theme.color).some((color) => color['surface-card'] !== undefined);
  const modeVars = (mode: string) => ({
    ...(cards ? { 'surface-card': 'initial' } : {}),
    ...theme.color[mode],
    ...theme.shadow[mode],
    ...theme.tokens?.[mode],
  });

  const rules = [rule(root, fixedVars(theme))];
  for (const mode of Object.keys(theme.color).filter((name) => CSS_NAME.test(name))) {
    const selector =
      mode === 'light'
        ? `${root}, ${root} [data-mode="light"]`
        : `${root}[data-mode="${mode}"], ${root} [data-mode="${mode}"]`;
    rules.push(rule(selector, modeVars(mode)));
  }
  rules.push(
    `@media (prefers-color-scheme: dark) {\n${rule(`${root}:not([data-mode])`, modeVars('dark'), '  ')}\n}`,
    `@media (prefers-reduced-motion: reduce) {\n${rule(root, { 'motion-distance': '0' }, '  ')}\n}`,
  );
  return `${rules.join('\n\n')}\n`;
}

/** Tokens that are the same in every mode. */
function fixedVars(theme: Theme): Record<string, string> {
  const faces = (list: readonly string[]) => list.map(cssFontFamily).join(', ');
  const fallbacks = scripts.map((script) => theme.font.fallbacks[script]);
  const vars: Record<string, string> = {
    'font-display': `${faces([...theme.font.display, ...fallbacks])}, system-ui, sans-serif`,
    'font-body': `${faces([...theme.font.body, ...fallbacks])}, system-ui, sans-serif`,
    'font-mono': `${faces(theme.font.mono)}, ui-monospace, "SF Mono", Menlo, monospace`,
  };
  for (const [group, { unit, names }] of Object.entries(numberTokens)) {
    const values: Record<string, number> = theme[group as NumberGroup];
    for (const name of names) vars[name] = `${values[name]}${unit}`;
  }
  for (const [name, [x1, y1, x2, y2]] of Object.entries(theme.easing)) {
    vars[name] = `cubic-bezier(${x1}, ${y1}, ${x2}, ${y2})`;
  }
  return vars;
}

/** A name a custom property or a `data-mode` value may have. */
const CSS_NAME = /^[A-Za-z0-9_-]+$/;

/**
 * Whether a value stays inside its declaration: no line break or `</`, quotes and brackets closed,
 * and no `{`, `}`, `;`, `<`, `>`, a comment or a trailing escape outside a quoted string.
 */
function staysInside(value: string): boolean {
  if (/[\n\r\f]|<\//.test(value)) return false;
  let quote = '';
  let depth = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i] as string;
    if (c === '\\') {
      if (i === value.length - 1) return false;
      i++;
    } else if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if ('{};<>'.includes(c) || (c === '/' && value[i + 1] === '*')) return false;
    else if (c === '(') depth++;
    else if (c === ')' && --depth < 0) return false;
  }
  return !quote && depth === 0;
}

/** A theme's own values never leave their rule: a declaration that would is left out. */
function rule(selector: string, vars: Record<string, string>, indent = ''): string {
  const lines = Object.entries(vars)
    .filter(([name, value]) => CSS_NAME.test(name) && staysInside(String(value)))
    .map(([name, value]) => `${indent}  --${name}: ${value};`);
  return [`${indent}${selector} {`, ...lines, `${indent}}`].join('\n');
}
