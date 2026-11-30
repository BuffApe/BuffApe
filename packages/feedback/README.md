# @buffcore/feedback

An extension (docs/EXTENSIONS.md): members send feedback from the app, and the Owner reads it and closes it in the console. It is also the reference for writing one (the `ape-add-extension` skill): a table, actions, an event, a default rule, a console section and an app screen.

- **Install:** `pnpm ape add @buffcore/feedback` shows what it asks for (it holds `content`, the members' own words; it calls no outside host) and writes its grant. **Remove:** `pnpm ape remove feedback` (`--drop-tables` drops its table first).
- **Its table:** `feedback_items`, exported and deleted with the account (privacy).
- **Its routes:** `feedback.send` (`POST /v1/ext/feedback/items`, a member); `feedback.list_items` (`GET /v1/admin/ext/feedback/items`, the Owner, an audited sensitive read); `feedback.close_item` (`POST /v1/admin/ext/feedback/items/:itemId/close`, the Owner; offered to machines).
- **Its event:** `feedback.sent`, about the feedback.
- **Its default rule:** a machine or an agent closes feedback without asking (`who: ['machines', 'agents'], do: 'run'`); with no rule it would wait for a person.
- **Its screens:** the console's Feedback section (`./admin`, after the product's own), and the app's "Send feedback", a route of one line in the product: `export { FeedbackScreen as default } from '@buffcore/feedback/app';`. Their views (`FeedbackView` in each entry) are for the product's prototype.

## License

Apache-2.0. Copyright © 2026 BuffApe. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
