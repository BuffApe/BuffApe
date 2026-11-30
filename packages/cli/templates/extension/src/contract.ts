import { route, zId } from '@buffcore/contracts';
import { z } from 'zod';

export const createItem = route({
  method: 'POST',
  path: '/v1/admin/ext/{{key}}/items',
  body: z.object({ accountId: zId, title: z.string().trim().min(1).max(200) }),
  response: z.object({ id: zId }),
  roles: ['owner'],
  name: 'create_item',
  description: 'Create an item for an account from its ID and a title. Returns the new item ID.',
  action: { risk: 'low' },
  mcp: true,
});

export const listItems = route({
  method: 'GET',
  path: '/v1/admin/ext/{{key}}/items',
  response: z.object({ items: z.array(z.object({ id: zId, title: z.string() })) }),
  roles: ['owner'],
  name: 'list_items',
  description:
    'Read all item IDs and titles in creation order. Use this to review the account items.',
  audit: 'sensitive-read',
  carries: ['content'],
  closedBecause: "An operator's console read",
});
