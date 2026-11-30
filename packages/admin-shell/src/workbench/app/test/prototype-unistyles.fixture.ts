// Only native styling is adapted in this browser fixture; the home, reducer and player are real.
import { type NativeTheme, themes, toNative } from '@buffcore/tokens';

const registry = new Map<string, NativeTheme>([['neutral-light', toNative(themes.neutral).light]]);
let current = 'neutral-light';
const rt = {
  insets: { top: 0, bottom: 0, left: 0, right: 0, ime: 0 },
  screen: { width: 1280, height: 800 },
  rtl: false,
};
export const StyleSheet = {
  configure: (config: {
    themes: Record<string, NativeTheme>;
    settings: { initialTheme: string };
  }) => {
    for (const [key, value] of Object.entries(config.themes)) registry.set(key, value);
    current = config.settings.initialTheme;
  },
  create: (sheet: unknown) =>
    typeof sheet === 'function'
      ? new Proxy({}, { get: (_, key) => sheet(registry.get(current), rt)[key] })
      : sheet,
};
export const useUnistyles = () => ({ theme: registry.get(current), rt });
export const UnistylesRuntime = {
  get themeName() {
    return current;
  },
  setTheme: (name: string) => {
    current = name;
  },
  getTheme: (name = current) => registry.get(name),
  updateTheme: (name: string, update: (theme: NativeTheme) => NativeTheme) =>
    registry.set(name, update(registry.get(name) as NativeTheme)),
};
export const UnistyleDependency = { Theme: 0 };
