import { describe, expect, it } from 'vitest';
import { extendTheme } from './extend.ts';
import { fontFaceCss, fontFileSuffix, themeFamilies, themeFontFiles } from './font-files.ts';
import { neutral } from './themes/neutral.ts';

const theme = extendTheme(neutral, {
  key: 'acme',
  label: 'Acme',
  font: { display: ['Inter Display'], body: ['Inter', 'system-ui'], mono: ['JetBrains Mono'] },
});

describe('the design system’s font files', () => {
  it('names the families the platform does not supply', () => {
    expect(themeFamilies(theme)).toEqual(
      expect.arrayContaining(['Inter Display', 'Inter', 'JetBrains Mono']),
    );
    expect(themeFamilies(theme)).not.toContain('system-ui');
  });

  it('matches each file to its family by name, with its weight and style', () => {
    const files = themeFontFiles(theme, [
      '/_fonts/InterVariable.woff2',
      '/_fonts/InterDisplay-SemiBold.woff2',
      '/_fonts/InterDisplay-BoldItalic.woff2',
      '/_fonts/JetBrainsMono-Regular.ttf',
      '/_fonts/JetBrainsMono-500.ttf',
      '/_fonts/Fraunces.woff2',
      '/_fonts/notes.txt',
    ]);
    expect(files).toEqual([
      {
        family: 'Inter',
        url: '/_fonts/InterVariable.woff2',
        weight: '100 900',
        style: 'normal',
        format: 'woff2',
      },
      {
        family: 'Inter Display',
        url: '/_fonts/InterDisplay-SemiBold.woff2',
        weight: '600',
        style: 'normal',
        format: 'woff2',
      },
      {
        family: 'Inter Display',
        url: '/_fonts/InterDisplay-BoldItalic.woff2',
        weight: '700',
        style: 'italic',
        format: 'woff2',
      },
      {
        family: 'JetBrains Mono',
        url: '/_fonts/JetBrainsMono-Regular.ttf',
        weight: '400',
        style: 'normal',
        format: 'truetype',
      },
      {
        family: 'JetBrains Mono',
        url: '/_fonts/JetBrainsMono-500.ttf',
        weight: '500',
        style: 'normal',
        format: 'truetype',
      },
    ]);
  });

  it('gives a file named only by its family every weight', () => {
    expect(themeFontFiles(theme, ['/f/Inter.ttf'])[0]?.weight).toBe('100 900');
  });

  it('matches the family exactly: Roboto never takes RobotoMono or RobotoCondensed', () => {
    const roboto = extendTheme(neutral, {
      key: 'roboto',
      label: 'Roboto',
      font: { display: ['Roboto'], body: ['Roboto'], mono: ['system-ui'] },
    });
    const urls = [
      '/f/RobotoMono-Bold.woff2',
      '/f/RobotoCondensed.woff2',
      '/f/Roboto-Bold.woff2',
      '/f/Roboto_600.woff2',
      '/f/RobotoVariable.woff2',
    ];
    expect(themeFontFiles(roboto, urls).map(({ url }) => url)).toEqual(urls.slice(2));
    expect(fontFileSuffix('Inter-Variable', 'Inter')).toBe('-variable');
    expect(fontFileSuffix('InterVariable', 'Inter')).toBe('variable');
    expect(fontFileSuffix('Inter', 'Inter')).toBe('');
    expect(fontFileSuffix('JetBrainsMono-Bold', 'JetBrains Mono')).toBe('-bold');
    expect(fontFileSuffix('RobotoMono', 'Roboto')).toBeUndefined();
    expect(fontFileSuffix('InterDisplay-Bold', 'Inter')).toBeUndefined();
  });

  it('writes one @font-face per file, its address quoted', () => {
    const css = fontFaceCss(themeFontFiles(theme, ['/_fonts/JetBrains%20Mono.woff2']));
    expect(css).toBe(
      '@font-face{font-family:"JetBrains Mono";src:url("/_fonts/JetBrains%20Mono.woff2") format("woff2");font-weight:100 900;font-style:normal;font-display:swap}',
    );
    expect(fontFaceCss([])).toBe('');
  });
});
