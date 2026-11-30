# Dependencies

## Connected mailbox reading

ImapFlow is pinned at `2.10.2` under MIT. The host installed it with scripts disabled. ImapFlow's logger is disabled.

| License | Dependencies |
|---|---|
| MIT | Direct dependencies `pino@10.3.1`, `libqp@3.0.1`, `socks@2.8.10`, `libmime@5.6.4`, `libbase64@1.4.1`, `iconv-lite@0.7.3`, `encoding-japanese@2.5.0`. Transitive dependencies `@pinojs/redact`, `atomic-sleep`, `ip-address`, `on-exit-leak-free`, `pino-abstract-transport`, `pino-std-serializers`, `process-warning`, `quick-format-unescaped`, `real-require` (two versions), `safe-stable-stringify`, `safer-buffer`, `smart-buffer`, `sonic-boom`, `thread-stream`. |
| ISC | `split2` |
| MIT option | `@zone-eu/mailsplit@5.4.30` offers MIT or EUPL-1.1+. |

The exact transitive versions are in [pnpm-lock.yaml](../pnpm-lock.yaml).
