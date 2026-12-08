// The studio: the workbench's frame and the pages drawn on it. The loop (a fresh product to the
// prototype) is first; the product's places come after.

export type * from './extensions/types.ts';
export { StudioFrame } from './frame/StudioFrame.tsx';
export { studioEnglish } from './i18n/english.ts';
export { studioLanguages } from './i18n/lang/index.ts';
export { StudioLoop, type StudioLoopProps } from './loop/StudioLoop.tsx';
export * from './loop/types.ts';
export type * from './run/types.ts';
export * from './types.ts';
export * from './work/later.ts';
export { StudioLater, type StudioLaterProps } from './work/StudioLater.tsx';
export type * from './work/types.ts';
