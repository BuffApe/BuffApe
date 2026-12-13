import { z } from 'zod';

/**
 * `ape ui`'s API, shared by the CLI's server and the workbench's page (docs/WORKBENCH.md).
 * Calls carry the run's token in `x-ape-token`, except the local code exchange.
 * `POST /api/run` takes `{ id, server? }` (the
 * server form, for the server's commands); `POST /api/stack` takes `{ action: 'start' | 'stop' }`.
 * Both answer 202 and the state shows the result.
 */
export const workbenchApi = {
  state: '/api/state',
  run: '/api/run',
  stack: '/api/stack',
  tokenHeader: 'x-ape-token',
  code: '/api/code',
  prototypeScenes: '/api/prototype/scenes',
  prototypeComp: '/api/prototype/comp',
  prototypeShot: '/api/prototype/shot',
  structureSurface: '/api/structure/surface',
  mergePreview: '/api/merge/preview',
  mergeHold: '/api/merge/hold',
  outside: '/api/outside',
  outsideAnswer: '/api/outside/answer',
  outsideMerge: '/api/outside/merge',
  /** The mark in the studio's top bar, served by the CLI beside its fonts. */
  mark: '/brand/mark.png',
} as const;

/** Only the local token guard offers the old tab a code field. */
export const localTokenRefusalSchema = z.object({
  reason: z.literal('local-token'),
  error: z.string(),
});
export const codeExchangeBodySchema = z.object({ code: z.string().max(200) }).strict();
export const codeExchangeReplySchema = z.object({ token: z.string().min(1) }).strict();
export * from './agent-table.ts';
export * from './workbench-agents.ts';
export * from './workbench-approval-copy.ts';
export * from './workbench-autopilot.ts';
export * from './workbench-chats.ts';
export * from './workbench-comments.ts';
export * from './workbench-comp.ts';
export * from './workbench-fresh.ts';
export * from './workbench-heart.ts';
export * from './workbench-host-parts.ts';
export * from './workbench-marks.ts';
export * from './workbench-outside.ts';
export * from './workbench-places.ts';
export * from './workbench-prototype.ts';
export * from './workbench-report.ts';
export * from './workbench-report-studio.ts';
export * from './workbench-save.ts';
export * from './workbench-start-sources.ts';
export * from './workbench-studio.ts';
export * from './workbench-usage.ts';
export * from './workbench-version.ts';
export * from './workbench-viewer.ts';
export * from './workbench-work.ts';
