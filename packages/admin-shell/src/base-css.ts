// The page's base styles under every theme's tokens: the console's, the prototype's and the workbench's.
import { PHONE_BELOW } from './use-narrow.ts';

export const BASE_CSS = `
*,*::before,*::after{box-sizing:border-box}
body{margin:0;background:var(--surface-canvas);color:var(--text-body);font-family:var(--font-body);font-size:var(--font-size-body);line-height:var(--line-height-body);-webkit-font-smoothing:antialiased}
button,input,textarea,select{font:inherit}
/* Icon paths redraw on press; keep the stable button as the pointer target. */
button svg{pointer-events:none}
::placeholder{color:var(--text-muted);opacity:1}
a{color:var(--text-link);text-underline-offset:0.18em}
:focus-visible{outline:var(--focus-ring-width) solid var(--focus-ring);outline-offset:var(--focus-ring-gap)}
.ac-skip-link{position:fixed;inset-block-start:var(--space-2);inset-inline-start:var(--space-2);z-index:60;padding:var(--space-3) var(--space-4);background:var(--surface-page);color:var(--text-link);border-radius:var(--radius-control);transform:translateY(calc(-100% - var(--space-2)))}
.ac-skip-link:focus{transform:none}
.ac-rail-drawer::backdrop{background:var(--surface-scrim)}
@media(max-width:${PHONE_BELOW - 1}px){
:where(.ac-admin-frame,.ac-auth-card) :is(button,a[href],input[type="checkbox"]){min-inline-size:var(--control-md);min-block-size:var(--control-md)}
:where(.ac-admin-frame,.ac-auth-card) a[href]{display:inline-flex;align-items:center}
:where(.ac-admin-frame,.ac-auth-card) fieldset:has(>button[aria-pressed]){min-block-size:calc(var(--control-md) + var(--space-1) + 2 * var(--border-width-hairline))}
}
[dir="rtl"] .ac-mirror{transform:scaleX(-1)}
@keyframes ac-spin{to{transform:rotate(360deg)}}
@keyframes ac-slide{from{inset-inline-start:-40%}to{inset-inline-start:100%}}
.ac-progress-slide{animation:ac-slide 1.6s ease-in-out infinite}
@media(prefers-reduced-motion:reduce){.ac-progress-slide{animation:none;inline-size:100%!important;opacity:.4}}
.ac-resize-handle{position:absolute;inset-block:0;inset-inline-start:calc(var(--space-2) * -1);inline-size:var(--space-4);cursor:col-resize;touch-action:none;z-index:2}
.ac-resize-handle::after{content:"";position:absolute;inset-block:0;inset-inline-start:calc(50% - 1px);inline-size:2px;background:transparent;transition:background var(--duration-fast) var(--ease-standard)}
.ac-resize-handle:hover::after,.ac-resize-handle:focus-visible::after,.ac-resize-handle[data-dragging]::after{background:var(--brand-solid)}
@keyframes ac-rise{from{opacity:0;transform:translateY(calc(8px * var(--motion-distance)))}to{opacity:1;transform:none}}
`;
