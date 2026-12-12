// Docs search's styles (P2's Ctrl K dialog and the results page): semantic tokens and logical
// properties only, so the theme draws light and dark and a right-to-left page mirrors by itself.
// Below 600px the dialog fills the screen, with "Cancel" in place of the key hints.

const PHONE = 599;
const HAIRLINE = 'var(--border-width-hairline) solid var(--border-hairline)';

export const SEARCH_CSS = `
.dc-kbd{display:inline-flex;align-items:center;justify-content:center;min-inline-size:1.6em;padding-inline:var(--space-1);border:${HAIRLINE};border-radius:var(--radius-xs);background:var(--surface-sunken);color:var(--text-muted);font-family:var(--font-mono);font-size:var(--font-size-label);line-height:var(--line-height-label)}
.pp-search .dc-kbd{flex:none}
html.dc-search-open{overflow:hidden}
.dc-search{position:fixed;inset:0;z-index:50;display:flex;justify-content:center;align-items:flex-start;padding:var(--space-20) var(--space-4) var(--space-4);background:var(--surface-scrim)}
.dc-search[hidden]{display:none}
.dc-search-box{display:flex;flex-direction:column;inline-size:40rem;max-inline-size:100%;max-block-size:100%;background:var(--surface-overlay);border:${HAIRLINE};border-radius:var(--radius-overlay);box-shadow:var(--shadow-overlay);overflow:hidden}
.dc-search-head{display:flex;align-items:center;gap:var(--space-2);padding-inline:var(--space-4);border-block-end:${HAIRLINE}}
.dc-search svg{flex:none;inline-size:var(--icon-sm);block-size:var(--icon-sm);color:var(--text-muted)}
.dc-search-head svg{inline-size:var(--icon-md);block-size:var(--icon-md)}
.dc-search-input{flex:1;min-inline-size:0;block-size:var(--control-xl);border:0;outline:0;background:transparent;color:var(--text-strong);font:inherit}
.dc-search-input::-webkit-search-cancel-button{display:none}
.dc-search-close{display:inline-flex;align-items:center;min-block-size:var(--target);padding:0;border:0;background:transparent;color:var(--text-link);font:inherit;cursor:pointer}
.dc-search-close span{display:none}
.dc-search-body{flex:1;display:grid;align-content:start;gap:var(--space-3);padding:var(--space-2);overflow-y:auto}
.dc-search-status{margin:0;padding:var(--space-2) var(--space-3) 0;color:var(--text-muted);font-size:var(--font-size-body-sm)}
.dc-search-status:empty{display:none}
.dc-search-list{display:grid;gap:var(--space-3)}
.dc-search-group{display:grid;gap:var(--space-1)}
.dc-search-group>p{margin:0;padding-inline:var(--space-3);color:var(--text-muted);font-size:var(--font-size-label);line-height:var(--line-height-label);font-weight:var(--weight-semibold)}
.dc-hit{display:flex;align-items:flex-start;gap:var(--space-3);padding:var(--space-3);border-radius:var(--radius-sm);color:var(--text-body);text-decoration:none}
.dc-hit:hover,.dc-hit[aria-selected="true"]{background:var(--surface-selected)}
.dc-hit svg{margin-block-start:var(--space-1)}
.dc-hit-main{flex:1;display:grid;gap:var(--space-1);min-inline-size:0}
.dc-hit-title{color:var(--text-strong);font-size:var(--font-size-body-sm);font-weight:var(--weight-semibold)}
.dc-hit-text{color:var(--text-body);font-size:var(--font-size-body-sm);line-height:var(--line-height-body-sm)}
.dc-hit mark{border-radius:var(--radius-xs);background:var(--brand-tint-strong);color:var(--text-strong)}
.dc-hit:not([aria-selected="true"]) .dc-hit-go{visibility:hidden}
[dir="rtl"] .dc-hit-go{transform:scaleX(-1)}
.dc-search-foot{display:flex;flex-wrap:wrap;gap:var(--space-5);padding:var(--space-3) var(--space-4);border-block-start:${HAIRLINE};color:var(--text-muted);font-size:var(--font-size-body-sm)}
.dc-hint{display:inline-flex;align-items:center;gap:var(--space-1)}
.dc-results{display:grid;align-content:start;gap:var(--space-6);inline-size:100%;max-inline-size:46rem;margin-inline:auto;padding:var(--space-10) var(--space-6)}
.dc-results-form{display:flex;gap:var(--space-2)}
.dc-results-form input{flex:1;min-inline-size:0;min-block-size:var(--target);padding-inline:var(--space-3);border:${HAIRLINE};border-radius:var(--radius-control);background:var(--surface-panel);color:var(--text-strong);font:inherit}
.dc-results-form button{border-color:var(--border-hairline)}
.dc-results ul{display:grid;gap:var(--space-1);margin:0;padding:0;list-style:none}
.dc-results-group{display:grid;gap:var(--space-2)}
@media (max-width:${PHONE}px){
.dc-search{padding:0;background:var(--surface-overlay)}
.dc-search-box{inline-size:100%;block-size:100%;border:0;border-radius:0;box-shadow:none}
.dc-search-close kbd{display:none}
.dc-search-close span{display:inline}
.dc-search-foot,.pp-search .dc-kbd,.dc-hit-go{display:none}
.dc-results{padding:var(--space-6) var(--space-4)}
}
`;
