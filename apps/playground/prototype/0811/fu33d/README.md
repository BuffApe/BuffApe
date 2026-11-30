# FU33d - structured agent replies, drawn

An approved drawing for UX-011, now wired to the served AgentMarkdown renderer (FU33).
The renderer extends the existing small text-only subset with six semantic heading
levels and simple pipe tables. HTML stays React text and links keep the existing allowlist.
No Markdown dependency, network action or real agent is added.

FU33Replies runs four synthetic states: headings, small table, long milestone table with
code, and malicious text. The state panel lets a person select any sample or replay the
reading journey one step at a time. Reloading resets the in-memory store.

Eight 0811-fu33d-* scenes show these states at 390 and 1440 pixels. English, Spanish and
pseudo-locales translate prose separately from literal Markdown markers, code and HTML
sample data. Pseudo link labels retain expansion and accents without decorative brackets,
because this subset accepts plain text labels. Wide tables stay in a keyboard-focusable
scroll region inside the reply bubble; the last column remains reachable in either direction.

From the repository root:

```powershell
pnpm exec vitest run --config apps/playground/prototype/0811/fu33d/vitest.config.ts
$env:FU33_BROWSER_URL='http://127.0.0.1:14813'
pnpm exec vitest run --config apps/playground/prototype/0811/fu33d/vitest.config.ts
```

The browser tests use Playwright headless Chromium. They check heading/table roles, code,
inert HTML/unsafe links, scroll containment and the last column, all four locales and both
widths. Every saved state's buttons and links are measured at 44 by 44 px or larger in
both modes, all four locales and both widths; links stay inside the reply. The local links
use the semantic target-size token with inline padding and wrapping. The reading journey
also runs with touch in English and Spanish. Snapshot checks
cover every mode and language; these scenes now exercise the served renderer.

Host review: shared registrations added in prototype/scenes.ts and
admin/src/prototype/views.ts, authorized by the night-run shared-registration exception.
The owner approved the look on 2026-11-12, with visible clipped table edges and full-width
reply cards required in the served build. The scene layout itself is unchanged by the wiring.

Proposed release note after approval and later wiring: Agent replies display headings and
readable tables; wide milestone tables scroll inside the reply.
