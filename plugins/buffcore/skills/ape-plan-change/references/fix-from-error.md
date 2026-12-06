# A fix from an error

`pnpm ape change new --from-error <group>` (or the `ape mcp` tool `change_from_error`) writes a `fix` change from an error group in the development database: what failed, where, how often, since when, and the top frames as `function@file`. `recent_errors` gives each group's id. The group was scrubbed when it was stored, and the file holds no person beyond an ID. Its header names the group (`error: <id>`), so a second ask returns the same file. It starts in the milestone `Fixes`; move it into a roadmap milestone if it belongs there, then build it as any change.
