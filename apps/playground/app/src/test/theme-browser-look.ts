import { configureThemes } from '@buffcore/app-shell/themes';
import { extendTheme, themes } from '@buffcore/tokens';

export const theme = extendTheme(themes.neutral, {
  key: 'color-test',
  label: 'Color test',
  color: {
    light: {
      'brand-solid': '#f6cc52',
      'brand-on-solid': '#141414',
      'text-strong': '#141414',
      'text-body': '#232323',
    },
    dark: {
      'brand-solid': '#e9bd45',
      'brand-on-solid': '#141414',
      'text-strong': '#f3f4f6',
      'text-body': '#f3f4f6',
      'surface-inverse': '#f3f4f6',
      'text-inverse': '#141414',
      'success-solid': '#235732',
      'success-on-solid': '#f3f4f6',
    },
  },
});

configureThemes(theme, { dev: false });
