# Two optional fields of a change file

For work finished without a `Change` trailer, set `doneIn` to the quoted commit ID (7–40 hex digits) that finished the change, and Work shows Done once main contains that commit.

A change with no screens (an extension or a backend change, never a `design` change) says so with `noScreens: true` in the header, beside `touches` and with no `screens` listed. It is coded with no prototype once main commits it. The line takes effect only once main commits it and the change has no prototype versions; Autopilot's automatic save of a step that changes whether a change needs its prototype waits for a person's own save (merging a coding branch that adds the line is not checked yet). A change with prototype versions, or any other value, keeps the prototype step.
