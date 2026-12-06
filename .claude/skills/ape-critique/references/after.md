# After the critique

1. The agent fixes the P0s and P1s; a change of look goes back through `ape-design-system`, the
   design check and the snapshot. A change of journey goes back through `plan/journeys.md` and the
   prototype.
2. Rerun the critique only when the person asks, or when the fixes changed the look or a journey.
3. The prototype's version is recorded only after the P0s are fixed (the fixes are another snapshot
   and another review). A person approves the commit. The critique is advice, never approval.
   `ape prototype version` refuses while `design/critique.md` marks an open P0, naming it: any line
   that starts with P0 (the Fix list's `- **P0**`) or marks one (`[P0]`, `| P0 |`), as the Autopilot
   approver reads it. Write P0 nowhere else. Once one is fixed, strike it through and say how:
   `- ~~**P0** <what>~~ <how it was fixed>`. Commit the critique, then take the snapshot again: the
   version reads the critique in the commit it records. With no critique on file the version is
   recorded and the command says so.
4. Update `design/critique.md` in place: one report, the current one; git keeps the older ones.
