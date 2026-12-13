# @buffcore/analytics

Usage events with no dependencies: the one list of events, the batch check, the install ID's rule, the public list and the sample. Usable by a plain Node server and by any product.

- **Collector:** `collect` checks a batch and writes it to a store; `forget` deletes one install ID everywhere it is kept.
- **Stores:** Postgres through any client with `query(text, params)` (`postgresStore`); SQLite from the `@buffcore/analytics/sqlite` subpath (Node's built-in).
- **Metrics:** `measure` answers a metric written as data: count, people, breakdown, funnel or trend.
- **Charts:** four SVG charts, `numberChart`, `lineChart`, `barsChart` and `funnelChart`.

Part of [BuffApe](https://github.com/buffape/buffape), the open-source way to build a product with AI agents. Start one with `npm create @buffcore@latest my-app`.
