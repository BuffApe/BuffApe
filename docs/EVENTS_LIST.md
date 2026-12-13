# The usage events

<!-- Written by `pnpm --filter @buffcore/analytics events-list` from `packages/analytics/src/events.ts`. Do not edit by hand. -->

When a person turns usage sharing on, the studio and `ape` send these events, and nothing else: `@buffcore/analytics` drops anything this list does not hold, on the computer and at the home. Every value comes from a fixed list, a range, a flag, a count or a version; never code, app data, prompts, file names, paths, links or keys. The one exception is `install_merged`, which names the install ID it replaced.

Every event carries `surface`: one of `studio`, `terminal`, `agent` (`terminal` is a person typing `ape`; `agent` is an agent running `ape` or calling `ape mcp`).

| Event | What it means | Properties |
|---|---|---|
| `studio_opened` | The studio opened. | `version`: a version, such as `0.8.54`<br>`system`: one of `windows`, `macos`, `linux`, `other`<br>`processor`: one of `x64`, `arm64`, `other`<br>`node`: a whole number<br>`agent`: one of `claude-code`, `codex`, `opencode`, `acp`, `none`<br>`level`: one of `auto`, `guide`, `review`, `lead` |
| `create_finished` | `ape create` finished. | `ok`: yes or no<br>`seconds`: seconds, as a range: `0-5`, `5-15`, `15-60`, `60-300`, `300-900`, `900-3600`, `3600+` |
| `agent_connected` | A coding agent was connected. | `agent`: one of `claude-code`, `codex`, `opencode`, `acp`<br>`ok`: yes or no |
| `preview_started` | The app started in the preview. | `ok`: yes or no<br>`seconds`: seconds, as a range: `0-5`, `5-15`, `15-60`, `60-300`, `300-900`, `900-3600`, `3600+`<br>`target`: one of `web`, `ios`, `android` |
| `place_opened` | A place in the studio was opened. | `place`: one of `brief`, `plan`, `brand`, `journeys`, `structure`, `prototype`, `build`, `release`, `live`, `work`, `issues`, `extensions`, `content`, `setup`, `agents`, `devices`, `dev`, `extension` |
| `agent_turn_finished` | An agent's turn finished (never what was said). | `agent`: one of `claude-code`, `codex`, `opencode`, `acp`<br>`ok`: yes or no<br>`seconds`: seconds, as a range: `0-5`, `5-15`, `15-60`, `60-300`, `300-900`, `900-3600`, `3600+`<br>`stopped`: yes or no |
| `check_finished` | A check finished. | `kind`: one of `types`, `lint`, `tests`, `sizes`<br>`ok`: yes or no |
| `change_merged` | A change was merged. | `files`: files, as a range: `0-2`, `2-5`, `5-20`, `20-50`, `50-200`, `200+` |
| `extension_added` | An extension was added: its name from the public library, otherwise `custom`. | `name`: one of `@buffcore/affiliates`, `@buffcore/blog`, `@buffcore/docs`, `@buffcore/feedback`, `@buffcore/payments`, `@buffcore/publish`, `@buffcore/site`, `@buffcore/waitlist`, `custom` |
| `deploy_finished` | A deploy finished. | `ok`: yes or no<br>`first`: yes or no |
| `upgrade_finished` | An upgrade finished. | `from`: a version, such as `0.8.54`<br>`to`: a version, such as `0.8.54`<br>`ok`: yes or no |
| `update_notice` | The new-version notice was shown or acted on. | `action`: one of `shown`, `opened`, `skipped`, `upgrade_started`<br>`from`: a version, such as `0.8.54`<br>`to`: a version, such as `0.8.54` |
| `error_shown` | An error was shown: where, and its kind, never its message. | `area`: one of `create`, `studio`, `agent`, `preview`, `prototype`, `checks`, `merge`, `install`, `extensions`, `content`, `deploy`, `upgrade`, `community`, `mcp`<br>`code`: one of `offline`, `unavailable`, `invalid`, `missing`, `refused`, `failed`, `timeout`, `conflict`, `check_failed`, `install_failed`, `auth_required`, `agent_not_acp`, `crashed` |
| `community_action` | A community action was taken. | `action`: one of `heart_opened`, `letter`, `star`, `report` |
| `install_merged` | Two copies of the install ID differed; the older stayed. `from` is the replaced ID. | `from`: an install ID |
| `mcp_tool_used` | An `ape mcp` tool was used. | `tool`: one of `app_inventory`, `db_schema`, `db_query`, `recent_errors`, `change_from_error`, `run_tests`, `search_docs`, `report_draft`, `report_send`, `agents_who`, `change_show`, `change_check`, `design_check`, `design_diff`, `prototype_snapshot`, `prototype_data`, `prototype_version`, `prototype_versions`, `prototype_compare`, `services_list`, `server_deploy`<br>`ok`: yes or no |

## Not sent yet

These are on the list, but nothing sends them yet: the studio's pieces for them are still to come.

- `loop_step_done`: A step of the loop was approved.
- `error_shown` with `area` `create`, `studio`, `checks`, `merge`, `install`, `extensions`, `content`, `deploy`, `upgrade`, `community`, `mcp`
- `error_shown` with `code` `offline`, `unavailable`, `invalid`, `missing`, `refused`, `conflict`, `install_failed`, `auth_required`, `agent_not_acp`, `crashed`
- `check_finished` with `kind` `types`, `lint`, `tests`
- `agent_connected` with `agent` `claude-code`, `codex`, `opencode`
- `preview_started` with `target` `ios`, `android`
