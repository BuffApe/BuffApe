// Writes docs/EVENTS_LIST.md, the public list of usage events, from the declarations.
import { writeFileSync } from 'node:fs';
import { eventsMarkdown } from '../src/markdown.ts';

writeFileSync(new URL('../../../docs/EVENTS_LIST.md', import.meta.url), eventsMarkdown());
