// The studio's own look for the shared page parts (Page, Tabs, Panel, Badge, Button, Chip). Only the
// studio's frame sets it; a product console never does, so its pages draw exactly as before.
import { type CSSProperties, createContext, useContext } from 'react';
import { panelSurface } from './styles.ts';

/** Null in a product console; in the studio, whether its page has a phone's width. */
export const StudioLook = createContext<{ narrow: boolean } | null>(null);

export const useStudioLook = () => useContext(StudioLook);

/**
 * True while something else on the screen waits for the person's answer (the agent's permission
 * card): the page's own primary buttons draw as secondary, so the one primary is the answer.
 */
export const QuietPrimary = createContext(false);

/** The small line above a title: mono capitals, as the studio's design draws it. */
export const studioEyebrow = {
  fontFamily: 'var(--font-mono)',
  fontSize: 'var(--font-size-caption)',
  lineHeight: 1,
  letterSpacing: 'var(--tracking-caps)',
  textTransform: 'uppercase',
  fontWeight: 'var(--weight-regular)',
  color: 'var(--text-muted)',
} as const;

/** A studio card: the panel's edge and corners on the card surface. */
export const studioCard: CSSProperties = {
  ...panelSurface,
  background: 'var(--surface-card)',
  boxShadow: 'none',
};
