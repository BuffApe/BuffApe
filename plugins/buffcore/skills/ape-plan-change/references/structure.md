# plan/structure.md: the table and its notes

Use one table, one row per section, with this exact header:
`| Section | First screen | Who | Place | Main |`. Main is `yes` or `no`; several rows can
be main (the starter has Home and Settings both main). File order ranks the main sections.
Names must be distinct within the same place and audience; Settings in app and console is fine.
First screen uses an existing inventory route (`/`, `/settings`) or console screen name.
A section a planned change adds names that change: `/billing (planned, C-020)`, where
C-020's file lists `'/billing'` under `touches.screens`. The studio shows it as planned until
the route exists, then as an ordinary row (the suffix can stay or go). Never invent a route
no change plans. The small CLI plan reader refuses missing or unknown first screens, a
planned screen its change does not list, repeated names, malformed rows and absent notes,
naming the offending row.
Nested screens go in short notes after the table: name their owning section and return target.
Sign-in/out and denied paths name a return or safe next destination. Add phone and wide-screen
notes: up to five phone places; over five, first four main sections plus More; wider, a labelled
rail; wide lists beside detail with selection preserved on resize. Console and public sections
keep separate frames. Audience is intent; existing access controls decide access.
SA4 will add section/screen coverage and traversal evidence; this file alone proves neither.
