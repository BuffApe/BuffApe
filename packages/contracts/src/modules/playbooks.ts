// Playbooks (`automation`): the product's Markdown playbooks, listed and read (offered to
// machines). Re-exported from `@buffcore/contracts/automation`.
import { z } from 'zod';
import { route } from '../route.ts';

/**
 * A playbook's area is its file's name without `.md`: lower case letters, digits, `-` and `_`.
 * Nothing else names a playbook, so no area reaches a path outside the folder.
 */
export const PLAYBOOK_AREA = /^[a-z0-9][a-z0-9_-]{0,63}$/;

const area = z.string().regex(PLAYBOOK_AREA, 'a playbook area like support');

/** One line in the list: the area and the title (the file's first `# ` heading, else the area). */
export const PlaybookRow = z.object({ area, title: z.string() });
export type PlaybookRow = z.infer<typeof PlaybookRow>;

/** A playbook in full: its Markdown, as the file reads. */
export const Playbook = PlaybookRow.extend({ body: z.string() });
export type Playbook = z.infer<typeof Playbook>;

export const listPlaybooks = route({
  method: 'GET',
  path: '/v1/admin/playbooks',
  response: z.object({ items: z.array(PlaybookRow) }),
  roles: ['owner'],
  name: 'list_playbooks',
  mcp: true,
  description:
    "The product's playbooks: plain-language rules per business area (support, content, operations), one Markdown file each. Lists each area with its title, in alphabetical order; an empty list when the product has none.",
});

export const readPlaybook = route({
  method: 'GET',
  path: '/v1/admin/playbooks/:area',
  params: z.object({ area }),
  response: Playbook,
  roles: ['owner'],
  name: 'read_playbook',
  mcp: true,
  description:
    'One playbook in full, as Markdown: the rules that agents and people follow for that business area. Read it before doing work in the area.',
});
