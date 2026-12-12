// The blog's own styles (P4's blog index, author page and post): the theme's semantic tokens and
// logical properties only, so light, dark and right to left follow the theme. Beside the frame's
// sheet (publish's `pp-*` classes, which the post reuses for its title, body and byline). Below
// 600px, as the frame, the grid becomes one column and controls grow to a finger's size.

const PHONE = 599;

const RULES = [
  '.bl-wrap{display:grid;gap:var(--space-12);max-inline-size:72rem;margin-inline:auto;padding:var(--space-12) var(--space-6)}',
  '.bl-head{display:grid;gap:var(--space-4)}',
  '.bl-head-row{display:flex;flex-wrap:wrap;align-items:end;justify-content:space-between;gap:var(--space-3)}',
  '.bl-head-row>div{display:grid;gap:var(--space-2);max-inline-size:40rem}',
  '.bl-author{display:flex;align-items:center;gap:var(--space-4)}',
  '.bl-author>span{display:grid;gap:var(--space-1)}',
  '.bl-avatar-big{inline-size:var(--control-xl);block-size:var(--control-xl)}',
  '.bl-rss{color:var(--text-muted)}',
  '.bl-pills{display:flex;flex-wrap:wrap;gap:var(--space-2)}',
  '.bl-pill{display:inline-flex;align-items:center;min-block-size:var(--target);padding-inline:var(--space-4);border-radius:var(--radius-pill);border:var(--border-width-hairline) solid var(--border-hairline);background:var(--surface-page);color:var(--text-body);font-size:var(--font-size-label);font-weight:var(--weight-medium);text-decoration:none}',
  '.bl-pill[aria-current]{background:var(--brand-tint);color:var(--brand-ink);font-weight:var(--weight-semibold)}',
  '.bl-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--space-10) var(--space-6)}',
  '.bl-tile{display:grid;align-content:start;gap:var(--space-4);color:inherit;text-decoration:none}',
  '.bl-tile>span{display:grid;gap:var(--space-2)}',
  '.bl-big{grid-template-columns:minmax(0,3fr) minmax(0,2fr);align-items:center;gap:var(--space-8)}',
  '.bl-kicker{color:var(--brand-ink);font-size:var(--font-size-label);line-height:var(--line-height-label);font-weight:var(--weight-semibold)}',
  '.bl-tile-title{color:var(--text-strong);font-family:var(--font-display);font-size:var(--font-size-title);line-height:var(--line-height-title);font-weight:var(--weight-heading)}',
  '.bl-big .bl-tile-title{font-size:var(--font-size-heading-2);line-height:var(--line-height-heading-2)}',
  '.bl-tile:hover .bl-tile-title{color:var(--text-link)}',
  '.bl-tile .pp-cover{aspect-ratio:3/2}',
  '.bl-big .pp-cover{aspect-ratio:16/9}',
  '.bl-look-1{background:var(--surface-sunken)}',
  '.bl-look-2{background:var(--brand-tint-strong)}',
  '.bl-pages{display:flex;align-items:center;justify-content:space-between;gap:var(--space-3);padding-block-start:var(--space-6);border-block-start:var(--border-width-hairline) solid var(--border-hairline)}',
  '.bl-pages a{min-block-size:var(--target);min-inline-size:var(--target);border:var(--border-width-control) solid var(--border-control);background:var(--surface-panel);color:var(--text-strong);text-decoration:none}',
  '.bl-pages>span:empty{inline-size:var(--target)}',
  '[dir=rtl] .bl-chevron{transform:scaleX(-1)}',
  '.bl-foot{display:flex;justify-content:center}',
  '.bl-all{color:var(--text-link);font-size:var(--font-size-label);font-weight:var(--weight-semibold);text-decoration:none}',
  '.bl-post>header{display:grid;gap:var(--space-4)}',
  '.bl-byline a{color:var(--text-strong);font-weight:var(--weight-semibold)}',
  '.bl-post-topics{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-2)}',
  '.bl-post-topics h2{margin:0;color:var(--text-muted);font-size:var(--font-size-label);font-weight:var(--weight-semibold)}',
  '.bl-turns{display:grid;gap:var(--space-3)}',
  '.bl-turn{display:grid;align-content:start;gap:var(--space-2);padding:var(--space-5);border:var(--border-width-hairline) solid var(--border-hairline);border-radius:var(--radius-lg);background:var(--surface-panel);text-decoration:none}',
  '.bl-turn strong{color:var(--text-link);font-family:var(--font-display);font-size:var(--font-size-heading-3);line-height:var(--line-height-heading-3)}',
  `@media (max-width:${PHONE}px){.bl-wrap{gap:var(--space-8);padding:var(--space-8) var(--space-4)}.bl-grid,.bl-big{grid-template-columns:1fr;gap:var(--space-8)}.bl-big .pp-cover{aspect-ratio:3/2}.bl-turn-word{display:none}}`,
];

/** The blog's sheet, put in the head of each blog page. */
export const BLOG_CSS = RULES.join('');
