# What to build, use or share

`plan/extensions.md` holds one line per capability the product needs. Only its bullet lines are read; headings, notes and comments stay as the person writes them.

```markdown
# Extensions

- use: uploads - photos on each job
- improve: @buffcore/feedback - a screenshot with each note
- build to share: sms - texting customers, as any shop would (extra: about half a day)
- request: calendar - most products book time
- product only: quotes - only this shop prices jobs this way
```

The kinds, and what each one starts:

- **use:** BuffCore, an installed extension or the catalog already has it. A catalog one is installed with `pnpm ape add <name>` (the `ape-add-extension` skill).
- **improve:** a catalog extension almost fits. Change a local copy in `packages/<key>`, and offer the change upstream.
- **build to share:** another product would need it the same way. Start it as an extension from the first day: `pnpm ape extension new <key>` (the `ape-add-extension` skill). Write its extra cost against building it inside the product, in the person's words: `(extra: about half a day)`.
- **request:** most products would need it. File a request to BuffCore (the `ape-request` skill) and build it to share meanwhile.
- **product only:** only this product needs it, or the answer is unclear. Build it in the product's own modules.

The test is "would another product need it the same way?". Put every answer in one round, each with a recommendation the person can accept with "yes": "3. Build texting to share? I recommend yes: any shop texts its customers the same way; it costs about half a day more."

An unknown kind is a problem `pnpm ape change` names by its line. The studio's Plan page shows the answers in groups, with the extra cost of building to share.
