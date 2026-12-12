// The docs blocks' styles (P2's docs components): semantic tokens only, logical properties only,
// so the product's theme draws light and dark, and a right-to-left page mirrors by itself. Every
// docs renderer carries the same sheet; the page's head holds it once (publish's `rendererCss`).
// Tabs and code groups switch with radio buttons and `:checked` (through `:has()`; a browser
// without it shows every panel stacked), the accordion is `<details>`: no
// JavaScript. Below 600px, as the frame, controls grow to a finger's size and cards stack.

/** The most tabs (or files) one block holds: the sheet has a rule for each place. */
export const MAX_TABS = 8;

const PHONE = 599;

const panels = Array.from(
  { length: MAX_TABS },
  (_, i) =>
    `.dc-tabs:has(>.dc-tab-row>.dc-tab-input:nth-of-type(${i + 1}):checked)>.dc-panels>.dc-panel:nth-child(${i + 1})`,
).join(',');

const tones = (
  [
    ['info', 'info'],
    ['tip', 'success'],
    ['warning', 'attention'],
    ['danger', 'error'],
  ] as const
)
  .map(
    ([tone, ink]) =>
      `.dc-callout-${tone}{background:var(--${ink}-tint);border-color:var(--${ink}-border)}.dc-callout-${tone} :is(.dc-callout-icon,.dc-callout-label){color:var(--${ink}-ink)}`,
  )
  .join('\n');

export const DOCS_CSS = `
.dc-icon{flex:none}
.dc-icon-sm{inline-size:var(--icon-sm);block-size:var(--icon-sm)}
.dc-icon-md{inline-size:var(--icon-md);block-size:var(--icon-md)}
.dc-rich{display:grid;gap:var(--space-2)}
.dc-rich :is(p,ul,ol,pre){margin:0}
.dc-callout{display:flex;gap:var(--space-3);padding:var(--space-4);border:var(--border-width-hairline) solid;border-radius:var(--radius-md)}
.dc-callout-icon{display:inline-flex}
.dc-callout>div{display:grid;gap:var(--space-1);min-inline-size:0}
.dc-callout-label{margin:0;font-size:var(--font-size-label);line-height:var(--line-height-label);font-weight:var(--weight-semibold)}
.dc-callout .dc-rich{font-size:var(--font-size-body);line-height:var(--line-height-body);color:var(--text-strong)}
${tones}
.dc-steps{display:grid;gap:var(--space-5);margin:0;padding:0;list-style:none}
.dc-steps>li{display:flex;gap:var(--space-4)}
.dc-step-n{flex:none;display:grid;place-items:center;inline-size:var(--control-sm);block-size:var(--control-sm);border-radius:var(--radius-pill);background:var(--brand-tint-strong);color:var(--brand-ink);font-size:var(--font-size-body);font-weight:var(--weight-semibold)}
.dc-steps>li>div{display:grid;gap:var(--space-1);min-inline-size:0}
.dc-step-title{margin:0;color:var(--text-strong);font-size:var(--font-size-body);line-height:var(--line-height-body);font-weight:var(--weight-semibold)}
.dc-steps .dc-rich{font-size:var(--font-size-body);line-height:var(--line-height-body)}
.dc-tabs{border:var(--border-width-hairline) solid var(--border-hairline);border-radius:var(--radius-md);overflow:hidden}
.dc-tab-row{position:relative;display:flex;flex-wrap:wrap;gap:0 var(--space-1);padding-inline:var(--space-2);border-block-end:var(--border-width-hairline) solid var(--border-hairline)}
.dc-tab-input{position:absolute;inset-block-start:0;inset-inline-start:0;inline-size:1px;block-size:1px;margin:0;opacity:0;pointer-events:none}
.dc-tab{display:inline-flex;align-items:center;min-block-size:var(--control-md);padding-inline:var(--space-3);border-block-end:var(--border-width-selected) solid transparent;color:var(--text-muted);font-size:var(--font-size-body-sm);font-weight:var(--weight-medium);cursor:pointer}
.dc-tab-input:checked+.dc-tab{border-block-end-color:var(--brand-solid);color:var(--text-strong)}
.dc-tab-input:focus-visible+.dc-tab{outline:var(--focus-ring-width) solid var(--focus-ring);outline-offset:calc(-1 * var(--focus-ring-width))}
@supports selector(:has(*)){.dc-panel{display:none}${panels}{display:block}}
.dc-tabs .dc-rich{padding:var(--space-4);font-size:var(--font-size-body);line-height:var(--line-height-body)}
.dc-code{background:var(--surface-sunken)}
.dc-code>.dc-tab-row{background:var(--surface-panel)}
.dc-code pre{margin:0;padding:var(--space-4);overflow-x:auto;background:transparent;border-radius:0}
.dc-code code{font-family:var(--font-mono);font-size:var(--font-size-body-sm);line-height:var(--line-height-body-sm);color:var(--text-strong)}
.dc-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--space-3)}
.dc-card{display:grid;gap:var(--space-2);align-content:start;padding:var(--space-4);border:var(--border-width-hairline) solid var(--border-hairline);border-radius:var(--radius-md);background:var(--surface-panel);color:var(--text-body);text-decoration:none}
a.dc-card:hover{border-color:var(--border-default)}
.dc-card-icon{display:inline-flex;color:var(--brand-ink)}
.dc-card-title{color:var(--text-strong);font-size:var(--font-size-body);line-height:var(--line-height-body);font-weight:var(--weight-semibold)}
.dc-card-text{color:var(--text-muted);font-size:var(--font-size-body-sm);line-height:var(--line-height-body-sm)}
.dc-accordion{border:var(--border-width-hairline) solid var(--border-hairline);border-radius:var(--radius-md)}
.dc-accordion>details{margin:0;border-block:0}
.dc-accordion>details+details{border-block-start:var(--border-width-hairline) solid var(--border-hairline)}
.dc-accordion summary{display:flex;align-items:center;justify-content:space-between;gap:var(--space-2);min-block-size:var(--control-md);padding-inline:var(--space-4);color:var(--text-strong);font-size:var(--font-size-body-sm);font-weight:var(--weight-medium);list-style:none;cursor:pointer}
.dc-accordion summary::-webkit-details-marker{display:none}
.dc-accordion details[open]>summary .dc-icon{transform:rotate(180deg)}
.dc-accordion .dc-rich{padding-inline:var(--space-4);padding-block-end:var(--space-4);font-size:var(--font-size-body-sm);line-height:var(--line-height-body-sm)}
.dc-figure{display:grid;gap:var(--space-2);margin:0}
.dc-figure>div{padding:var(--space-5);border:var(--border-width-hairline) solid var(--border-hairline);border-radius:var(--radius-md);background:var(--surface-sunken)}
.dc-figure img{display:block;max-inline-size:100%;block-size:auto;margin-inline:auto;border-radius:var(--radius-sm)}
.dc-figure figcaption{color:var(--text-muted);font-size:var(--font-size-body-sm);line-height:var(--line-height-body-sm);text-align:center}
@media (max-width:${PHONE}px){
.dc-tab,.dc-accordion summary{min-block-size:var(--target);min-inline-size:var(--target)}
.dc-cards{grid-template-columns:1fr}
.dc-figure>div{padding:var(--space-3)}
}
`;
