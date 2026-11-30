/**
 * Stand-in for Unistyles in tests (this package's and the app shell's, by alias): stylesheets
 * read the current theme, the real theme values, so tests can check which tokens a state uses.
 * Neutral's light mode until `StyleSheet.configure` registers themes; `updateTheme` changes one,
 * and a component shows it when it renders again (real Unistyles redraws it in place).
 */
import { type NativeTheme, themes, toNative } from '@buffcore/tokens';
import { type Mock, vi } from 'vitest';

const registry = new Map<string, NativeTheme>([['neutral-light', toNative(themes.neutral).light]]);
let current = 'neutral-light';
const theme = () => registry.get(current) as NativeTheme;
const rt = {
  insets: { top: 0, bottom: 0, left: 0, right: 0, ime: 0 },
  screen: { width: 1024, height: 768 },
  colorScheme: 'light',
  rtl: false,
};

type Sheet = (t: NativeTheme, r: typeof rt) => Record<string, unknown>;

/** Every style a stylesheet produced, in order, for tests of what a stylesheet holds. */
export const drawn: Record<string, unknown>[] = [];
const note = (style: unknown) => {
  if (style && typeof style === 'object') drawn.push(style as Record<string, unknown>);
  return style;
};

export const StyleSheet = {
  configure: vi.fn(
    (config: { themes: Record<string, NativeTheme>; settings: { initialTheme: string } }) => {
      registry.clear();
      for (const [name, values] of Object.entries(config.themes)) registry.set(name, values);
      current = config.settings.initialTheme;
    },
  ),
  create: (sheet: unknown) =>
    typeof sheet === 'function'
      ? new Proxy(
          {},
          {
            get: (_, key: string) => {
              const style = (sheet as Sheet)(theme(), rt)[key];
              return typeof style === 'function'
                ? Object.assign((...args: unknown[]) => note(style(...args)), style)
                : note(style);
            },
          },
        )
      : sheet,
};
export const useUnistyles = () => ({ theme: theme(), rt });
export const UnistylesRuntime: {
  setTheme: Mock;
  themeName: string;
  getTheme: (name?: string) => NativeTheme;
  updateTheme: Mock<(name: string, update: (values: NativeTheme) => NativeTheme) => void>;
} = {
  setTheme: vi.fn(),
  themeName: 'neutral-light',
  getTheme: (name = current) => registry.get(name) as NativeTheme,
  updateTheme: vi.fn((name: string, update: (values: NativeTheme) => NativeTheme) => {
    registry.set(name, update(registry.get(name) as NativeTheme));
  }),
};
// Objects, not enums: Node's type stripping (erasableSyntaxOnly) runs only erasable TypeScript.
export const UnistyleDependency = { Theme: 0 } as const;
export const StatusBarStyle = { Default: 'default', Light: 'light', Dark: 'dark' } as const;
