import type { Colors, Theme } from '../theme.ts';
import { neutral } from './neutral.ts';

/**
 * The dark ground Bold keeps in both light and dark mode: it is a dark-first look, so a phone in
 * light mode still shows it. Status colors are Neutral's dark ones, except success, moved to teal
 * so the lime main action never reads as "correct".
 */
const night: Colors = {
  ...neutral.color.dark,
  'surface-canvas': '#08090f',
  'surface-page': '#0e0f1a',
  'surface-panel': '#15172a',
  'surface-sunken': '#0a0b14',
  'surface-hover': '#23253a',
  'surface-pressed': '#2c2f47',
  'surface-selected': '#222a12',
  'surface-inverse': '#f4f4f8',
  'surface-overlay': '#1b1d2e',
  'text-strong': '#f4f4f8',
  'text-body': '#e4e4ec',
  'text-muted': '#b4b6c8',
  'text-subtle': '#a3a5bb',
  'text-disabled': '#9c9eb4',
  'text-inverse': '#0e0f1a',
  'text-link': '#c6f432',
  'border-hairline': '#23253a',
  'border-default': '#2a2c40',
  'border-control': '#7c7f99',
  'border-strong': '#c9cadb',
  'focus-ring': '#c6f432',
  'focus-ring-offset': '#0e0f1a',
  'brand-solid': '#c6f432',
  'brand-hover': '#d4f86a',
  'brand-pressed': '#e1fb98',
  'brand-on-solid': '#0e0f1a',
  'brand-tint': '#222a12',
  'brand-tint-strong': '#33401a',
  'brand-ink': '#d4f86a',
  'brand-border': '#8fb51f',
  'success-tint': '#0f2a2c',
  'success-tint-strong': '#123a3d',
  'success-border': '#2a7a80',
  'success-solid': '#4fd8e0',
  'success-on-solid': '#062226',
  'success-ink': '#a8eef2',
};

/**
 * Bold, a starter theme: short, fast, a little bold. A dark ground, heavy tight headings, a lime
 * pill button. Anything not set here is Neutral's.
 */
export const bold: Theme = {
  ...neutral,
  key: 'bold',
  label: 'Bold',
  style: { controls: 'pill', surfaces: 'raised', density: 'comfortable', motion: 'lively' },
  color: {
    light: night,
    dark: night,
    contrast: {
      ...neutral.color.contrast,
      'surface-selected': '#f2f8dc',
      'text-link': '#334400',
      'focus-ring': '#3d5200',
      'brand-solid': '#334400',
      'brand-hover': '#283600',
      'brand-pressed': '#1d2700',
      'brand-on-solid': '#ffffff',
      'brand-tint': '#f6fbe4',
      'brand-tint-strong': '#e6f3b8',
      'brand-ink': '#283600',
      'brand-border': '#4f6a00',
      'success-tint': '#ebfbfc',
      'success-tint-strong': '#cdf1f3',
      'success-border': '#005a60',
      'success-solid': '#00474d',
      'success-on-solid': '#ffffff',
      'success-ink': '#002e33',
    },
  },
  shadow: {
    ...neutral.shadow,
    light: neutral.shadow.dark,
  },
  radius: {
    ...neutral.radius,
    'radius-control': 999,
    'radius-chip': 999,
    'radius-panel': 16,
    'radius-overlay': 24,
  },
  border: { ...neutral.border, 'border-width-panel': 0 },
  weight: { ...neutral.weight, 'weight-heading': 800 },
  tracking: { ...neutral.tracking, 'tracking-tight': -0.03 },
};
