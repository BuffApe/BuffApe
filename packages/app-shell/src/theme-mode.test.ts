import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const modes = ['light', 'dark', 'contrast'];
beforeEach(() => vi.resetModules());
afterEach(() => vi.restoreAllMocks());

describe('the app’s active theme mode', () => {
  it.each([
    ['dark', 'light'],
    ['light', 'dark'],
  ] as const)('uses an explicit %s in a %s device scheme', async (mode, scheme) => {
    const { Appearance } = await import('react-native');
    const device = vi.spyOn(Appearance, 'getColorScheme').mockReturnValue(scheme);
    const { resolveThemeMode } = await import('./theme-mode.ts');
    expect(resolveThemeMode(mode, modes)).toBe(mode);
    expect(resolveThemeMode('contrast', modes)).toBe('contrast');
    expect(resolveThemeMode('unknown', modes)).toBe('light');
    expect(device).not.toHaveBeenCalled();
  });

  it.each(['light', 'dark'] as const)('uses %s once when the mode is system', async (scheme) => {
    const { Appearance } = await import('react-native');
    const device = vi.spyOn(Appearance, 'getColorScheme').mockReturnValue(scheme);
    const { resolveThemeMode } = await import('./theme-mode.ts');
    expect(resolveThemeMode('system', modes)).toBe(scheme);
    device.mockReturnValue(scheme === 'dark' ? 'light' : 'dark');
    expect(resolveThemeMode('system', modes)).toBe(scheme);
    expect(device).toHaveBeenCalledTimes(1);
  });
});
