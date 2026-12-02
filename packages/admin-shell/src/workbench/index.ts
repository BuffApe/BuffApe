/** The local studio served by `ape ui`, bundled by the CLI at build time. */

export { type StudioActions, studioActions } from './app/actions.ts';
export { frameProps } from './app/frame.ts';
export type { StudioHostPartModule } from './app/host-part-loader.ts';
export { mountStudio, type StudioMountProps, StudioRoot } from './app/mount.tsx';
export type { HostPart, HostParts } from './app/places.ts';
export { StudioApp, type StudioAppProps } from './app/StudioApp.tsx';
export { workbenchCatalog } from './catalog.ts';
export { extendStudioTheme } from './host-theme.ts';
export * from './studio/index.ts';
export { theme as studioTheme } from './theme.ts';
export * from './types.ts';
