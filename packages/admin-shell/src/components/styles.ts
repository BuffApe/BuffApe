// Text and surface styles shared by the data, frame and screen components.
import type { CSSProperties } from 'react';

export const captionText: CSSProperties = {
  fontSize: 'var(--font-size-caption)',
  lineHeight: 'var(--line-height-caption)',
  fontWeight: 'var(--weight-semibold)',
  color: 'var(--text-muted)',
};

export const bodyText: CSSProperties = {
  fontSize: 'var(--font-size-body-sm)',
  lineHeight: 'var(--line-height-body-sm)',
  color: 'var(--text-body)',
};

export const monoText: CSSProperties = {
  fontFamily: 'var(--font-mono)',
  fontSize: 'var(--font-size-caption)',
  lineHeight: 'var(--line-height-caption)',
};

export const panelSurface: CSSProperties = {
  background: 'var(--surface-panel)',
  border: 'var(--border-width-panel) solid var(--border-hairline)',
  borderRadius: 'var(--radius-panel)',
  boxShadow: 'var(--shadow-panel)',
};
