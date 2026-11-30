---
default: claude
work: {}
# model: { planning: sonnet-5.5 }
# effort: { planning: high }
level: guide
---

# Who does what

The default does work without an assignment, and the loop's process work and chats.
Assign planning, design, coding, tests, validation and fixes under `work`.
Levels: auto, guide, review, lead.

`model` chooses the model per work; `effort` chooses how much reasoning it uses.
Omit a field to use the agent's default. Explicit `auto` (in any case) asks the
main agent to choose per started task and report its choice. The commented
example fixes planning's model and effort. Only main's committed file counts
for model and effort; save your choices there before they take effect.

If an assigned agent cannot run, the default takes over. `ape who` reports the
choice and the agents available on this computer. It warns when validation uses
the same agent as coding. A default that cannot run still needs your attention.
