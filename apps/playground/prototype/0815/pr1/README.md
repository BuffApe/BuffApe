# The built Prototype page

These scenes compose the production `PrototypePage` and `StudioFrame` with explicit sample
records. They cover the app, a stopped stack, no home, one version and missing approval rights
at 1280 and 390. Review callbacks are inert; the app URL names the real Notes home.

The family `0815-pr1-*` passed its snapshot: 10 scenes, 20 PNGs, zero problems.
Reports are in `prototype/snapshots/ec2df8ea/`.

Use `prototype/snapshots/ec2df8ea/pr1-review/` to inspect the embedded app: those eight images
are taken by `prototype-home-browser.test.ts` from the real `createUiServer`/`listenLocal` server,
with a temporary product and the real Notes home on a second origin. They wait for readiness,
in English and Spanish, light and dark, at 1280×800 and 390×844. `readings.json` records the
studio origin, Play row bottom, contrast and horizontal containment, including all seven Notes journeys.
The frame grows after Play and scrolls into view; on phones its content scrolls within the available width.

The standard scenes run in the console, which is not the studio. Their app frame now shows
loading followed by the own-tab fallback: the console is deliberately refused by `frame-ancestors`.
The CLI waits for scene frames, not prototype-home readiness; the app-ready images above prove the home.
No CLI browser-wait behavior changed in this slice. [The prototype connection](../../../../../docs/PROTOTYPE.md)
states the framing and static-host limits.
