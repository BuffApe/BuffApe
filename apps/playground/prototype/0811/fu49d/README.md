# FU49d · tablet orientation

Drawing only: synthetic app and console scenes, no requests or production wiring.
Tablet orientation changes the local frame's viewport ratio (768 × 1024 or 1024 × 768).
The frame fits its available width; sample content reflows and scrolls within it.
This is a layout drawing, not device emulation or a native build.

Scene, surface and device changes retain orientation and journey step. Desktop uses a fixed
1280 × 800 sample frame, hides tablet rotation and explains that the tablet selection is remembered.
Six saved states cover both orientations, long and empty scenes, console and desktop.
The replay rotates, changes scene and surface, visits desktop and returns to the remembered tablet.
Drawing controls reset seeds or replay actions; any manual action takes over from replay.

Proposed release note after approval and wiring: tablet previews offer portrait and landscape,
retaining orientation when changing scenes and keeping the frame within the studio width.

Independent critique, owner look and host final verification remain pending.

See [VERIFICATION.md](VERIFICATION.md) for checks, snapshot artifacts and the full-page review command.
