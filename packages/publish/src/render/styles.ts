// The public frame's styles (P2): semantic tokens only, logical properties only, so a right-to-left
// page mirrors by itself. The product's theme supplies the tokens' values, light and dark
// (`data-mode` on the root, else the device's setting). Below 600px the sidebar and "On this page"
// fold into `<details>`, so a phone reads without JavaScript.

const PHONE = 599;

export const FRAME_CSS = `
*,*::before,*::after{box-sizing:border-box}
html{background:var(--surface-page);color:var(--text-body)}
body{margin:0;font-family:var(--font-body);font-size:var(--font-size-body);line-height:var(--line-height-body);-webkit-font-smoothing:antialiased}
a{color:var(--text-link);text-underline-offset:0.18em}
:focus-visible{outline:var(--focus-ring-width) solid var(--focus-ring);outline-offset:var(--focus-ring-gap)}
.pp-skip{position:absolute;inset-inline-start:var(--space-2);inset-block-start:var(--space-2);padding:var(--space-2) var(--space-3);background:var(--surface-page);transform:translateY(-200%)}
.pp-skip:focus{transform:none}
.pp-frame{display:flex;flex-direction:column;min-block-size:100vh}
.pp-main{flex:1}
.pp-banner{display:flex;justify-content:center;gap:var(--space-2);padding:var(--space-2) var(--space-4);background:var(--brand-tint);color:var(--brand-ink);font-size:var(--font-size-body-sm);text-align:center}
.pp-banner p{margin:0}
.pp-banner a{color:var(--brand-ink);font-weight:var(--weight-semibold)}
.pp-top{border-block-end:var(--border-width-hairline) solid var(--border-hairline);background:var(--surface-page)}
.pp-bar{display:flex;align-items:center;gap:var(--space-3);padding-inline:var(--space-6);min-block-size:var(--height-top-bar)}
.pp-brand{display:inline-flex;align-items:center;gap:var(--space-2);color:var(--text-strong);text-decoration:none;font-family:var(--font-display);font-weight:var(--weight-bold);font-size:var(--font-size-body-lg)}
.pp-mark{inline-size:var(--icon-lg);block-size:var(--icon-lg);border-radius:var(--radius-sm);background:var(--brand-solid)}
.pp-grow{flex:1}
.pp-control{display:inline-flex;align-items:center;justify-content:center;gap:var(--space-2);min-block-size:var(--control-md);padding-inline:var(--space-3);border-radius:var(--radius-control);border:var(--border-width-control) solid transparent;color:var(--text-body);background:transparent;font:inherit;font-size:var(--font-size-body-sm);font-weight:var(--weight-medium);text-decoration:none;cursor:pointer}
.pp-menu{display:flex;gap:var(--space-1);margin:0;padding:0;list-style:none}
.pp-tabs{display:flex;gap:var(--space-4);padding-inline:var(--space-6);overflow-x:auto}
.pp-tabs a{padding-inline:0;border-radius:0;border-block-end:var(--border-width-selected) solid transparent;color:var(--text-muted)}
.pp-tabs a[aria-current]{border-block-end-color:var(--brand-solid);color:var(--text-strong);font-weight:var(--weight-semibold)}
.pp-search{display:flex;align-items:center;gap:var(--space-2);inline-size:18rem;min-block-size:var(--control-md);margin:0;padding-inline:var(--space-3);border:var(--border-width-hairline) solid var(--border-hairline);border-radius:var(--radius-control);background:var(--surface-sunken)}
.pp-search input{flex:1;min-inline-size:0;border:0;background:transparent;color:var(--text-strong);font:inherit;font-size:var(--font-size-body-sm)}
.pp-search input::placeholder{color:var(--text-muted);opacity:1}
.pp-lang{position:relative}
.pp-lang summary{list-style:none}
.pp-lang summary::-webkit-details-marker{display:none}
.pp-lang ul{position:absolute;inset-inline-end:0;z-index:10;min-inline-size:12rem;margin:0;padding:var(--space-1);list-style:none;background:var(--surface-panel);border:var(--border-width-hairline) solid var(--border-hairline);border-radius:var(--radius-md);box-shadow:var(--shadow-overlay)}
.pp-lang a{display:flex;justify-content:flex-start}
.pp-foot{display:flex;align-items:center;flex-wrap:wrap;gap:var(--space-4);padding:var(--space-8) var(--space-6);border-block-start:var(--border-width-hairline) solid var(--border-hairline)}
.pp-foot a{color:var(--text-muted)}
.pp-muted{margin:0;color:var(--text-muted);font-size:var(--font-size-body-sm);line-height:var(--line-height-body-sm)}
.pp-label{margin:0;color:var(--text-muted);font-size:var(--font-size-label);line-height:var(--line-height-label);font-weight:var(--weight-semibold)}
.pp-title{margin:0;color:var(--text-strong);font-family:var(--font-display);font-size:var(--font-size-heading-1);line-height:var(--line-height-heading-1);font-weight:var(--weight-heading);letter-spacing:var(--tracking-tight)}
.pp-lead{margin:0;color:var(--text-muted);font-size:var(--font-size-body-lg);line-height:var(--line-height-body-lg)}
.pp-docs{display:grid;grid-template-columns:15rem minmax(0,46rem) 13rem;justify-content:center;gap:var(--space-12);padding:var(--space-10) var(--space-6)}
.pp-side summary,.pp-toc summary{display:flex;align-items:center;justify-content:space-between;min-block-size:var(--target);color:var(--text-strong);font-weight:var(--weight-semibold);cursor:pointer}
.pp-side ul,.pp-toc ul{display:grid;margin:0;padding:0;list-style:none}
.pp-side a{display:block;padding:var(--space-1) var(--space-3);border-radius:var(--radius-sm);color:var(--text-body);text-decoration:none;font-size:var(--font-size-body-sm)}
.pp-side a[aria-current]{background:var(--brand-tint);color:var(--brand-ink);font-weight:var(--weight-semibold)}
.pp-group{display:grid;gap:var(--space-1);margin-block-end:var(--space-6)}
.pp-group>p{padding-inline:var(--space-3);color:var(--text-strong)}
.pp-toc ul{gap:var(--space-1);border-inline-start:var(--border-width-hairline) solid var(--border-hairline)}
.pp-toc a{display:block;padding-block:var(--space-1);padding-inline-start:var(--space-3);color:var(--text-muted);text-decoration:none;font-size:var(--font-size-body-sm)}
.pp-toc .pp-l3 a{padding-inline-start:var(--space-6)}
.pp-article{display:grid;gap:var(--space-6);min-inline-size:0}
.pp-article>header{display:grid;gap:var(--space-3)}
.pp-head-row{display:flex;align-items:flex-start;gap:var(--space-4)}
.pp-head-row>.pp-title{flex:1;min-inline-size:0}
.pp-tools{flex:none;display:flex;gap:var(--space-2)}
.pp-body{display:grid;gap:var(--space-4);font-size:var(--font-size-body-lg);line-height:var(--line-height-body-lg)}
.pp-body :is(p,ul,ol,pre,figure){margin:0}
.pp-body :is(h2,h3,h4){margin:var(--space-4) 0 0;color:var(--text-strong);font-family:var(--font-display);font-weight:var(--weight-heading)}
.pp-body h2{font-size:var(--font-size-heading-2);line-height:var(--line-height-heading-2)}
.pp-body :is(h3,h4){font-size:var(--font-size-heading-3);line-height:var(--line-height-heading-3)}
.pp-body code{font-family:var(--font-mono);font-size:var(--font-size-body-sm);color:var(--text-strong)}
.pp-body pre{overflow-x:auto;padding:var(--space-4);border-radius:var(--radius-md);background:var(--surface-sunken)}
.pp-body img{display:block;max-inline-size:100%;block-size:auto;border-radius:var(--radius-md)}
.pp-note{display:inline-flex;justify-self:start;gap:var(--space-2);margin:0;padding:var(--space-1) var(--space-3);border-radius:var(--radius-pill);background:var(--info-tint);color:var(--info-ink);font-size:var(--font-size-body-sm)}
.pp-preview{padding:var(--space-2) var(--space-4);background:var(--attention-tint);color:var(--attention-ink);text-align:center;font-size:var(--font-size-body-sm)}
.pp-pager{display:flex;gap:var(--space-3)}
.pp-pager a{flex:1 1 0;display:grid;gap:var(--space-1);padding:var(--space-4);border:var(--border-width-hairline) solid var(--border-hairline);border-radius:var(--radius-md);text-decoration:none}
.pp-pager a[rel=next]{justify-items:end}
.pp-pager strong{color:var(--text-link)}
.pp-narrow{display:grid;gap:var(--space-8);max-inline-size:46rem;margin-inline:auto;padding:var(--space-12) var(--space-6)}
.pp-byline{display:flex;align-items:center;gap:var(--space-3)}
.pp-avatar{display:grid;place-items:center;inline-size:var(--control-lg);block-size:var(--control-lg);border-radius:var(--radius-pill);background:var(--brand-tint-strong);color:var(--brand-ink);font-weight:var(--weight-semibold)}
.pp-cover{position:relative;overflow:hidden;aspect-ratio:2/1;margin:0;border-radius:var(--radius-lg);background:var(--brand-tint)}
.pp-cover img{inline-size:100%;block-size:100%;object-fit:cover}
.pp-dot{position:absolute;aspect-ratio:1;border-radius:var(--radius-pill)}
.pp-topics{display:flex;flex-wrap:wrap;gap:var(--space-2);margin:0;padding:0;list-style:none}
.pp-topics li{padding:var(--space-1) var(--space-3);border-radius:var(--radius-pill);background:var(--surface-sunken);font-size:var(--font-size-body-sm)}
.pp-page{display:grid;gap:var(--space-12);max-inline-size:72rem;margin-inline:auto;padding:var(--space-12) var(--space-6)}
.pp-section{display:grid;gap:var(--space-4)}
.pp-missing{display:grid;justify-items:center;gap:var(--space-4);max-inline-size:36rem;margin-inline:auto;padding:var(--space-20) var(--space-4);text-align:center}
.pp-missing .pp-search{inline-size:100%;min-block-size:var(--control-xl);background:var(--surface-panel)}
.pp-only-phone{display:none}
@media (max-width:${PHONE}px){
.pp-bar{padding-inline:var(--space-2);gap:var(--space-1)}
.pp-tabs{padding-inline:var(--space-4)}
.pp-control,.pp-side summary,.pp-toc summary{min-block-size:var(--target);min-inline-size:var(--target)}
.pp-grow{display:none}
.pp-search{inline-size:auto;flex:1;min-inline-size:0}
.pp-search input{inline-size:100%}
.pp-lang ul{max-inline-size:calc(100vw - 2 * var(--space-2))}
.pp-only-wide,.pp-lang-name{display:none}
.pp-only-phone{display:block}
.pp-docs{display:block;padding:var(--space-6) var(--space-4)}
.pp-docs details{margin-block-end:var(--space-4);border-block:var(--border-width-hairline) solid var(--border-hairline)}
.pp-pager,.pp-foot{flex-direction:column;align-items:stretch}
.pp-head-row{display:contents}
.pp-head-row>.pp-tools{order:1}
.pp-pager a[rel=next]{justify-items:start}
.pp-narrow,.pp-page{padding:var(--space-6) var(--space-4)}
.pp-missing{padding-block:var(--space-12)}
}
`;
