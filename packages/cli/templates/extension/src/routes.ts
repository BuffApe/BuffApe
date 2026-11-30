import { emit } from '@buffcore/modules/events';
import { handle } from '@buffcore/server';
import { createItem, listItems } from './contract.ts';
import { ItemEntity } from './entity.ts';

export const routes = [
  handle(
    createItem,
    async ({ body }, ctx) => {
      const item = await ctx.em.transactional(async (em) => {
        const made = em.create(ItemEntity, body);
        await em.flush();
        await emit({ ...ctx, em }, '{{key}}.created', {
          subject: { type: '{{key}}', id: made.id },
        });
        return made;
      });
      return { id: item.id };
    },
    {
      describe: async (_req, ctx) => ({ effects: [ctx.t('{{key}}.effects.create')], undo: null }),
    },
  ),
  handle(listItems, async (_req, ctx) => {
    const rows = await ctx.em.find(ItemEntity, {}, { orderBy: { id: 'asc' } });
    return { items: rows.map(({ id, title }) => ({ id, title })) };
  }),
];
