// What each full-screen moment shows: the way to look (play one device, or lay every screen out),
// the app, the device and the tool.
import type { LoopMoment } from './types.ts';

export type FsTool = 'interact' | 'select' | 'comment' | 'draw' | 'area';

export interface FsView {
  mode: 'play' | 'overview';
  app: 'patient' | 'console';
  device: 'phone' | 'tablet' | 'desktop';
  tool: FsTool;
  /** The panel on the right holds marks and a plan. */
  planning?: boolean;
}

export const FS_VIEWS: Partial<Record<LoopMoment, FsView>> = {
  'fs-tablet': { mode: 'play', app: 'patient', device: 'tablet', tool: 'interact' },
  'fs-overview': { mode: 'overview', app: 'patient', device: 'phone', tool: 'interact' },
  'fs-change': { mode: 'play', app: 'console', device: 'desktop', tool: 'area', planning: true },
};

export const TOOLS: readonly FsTool[] = ['interact', 'select', 'comment', 'draw', 'area'];
