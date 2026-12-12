// The `ape-content-hooks` skill's example, as a product writes it: a subscriber that hears each
// publish, and a check that refuses a page with no summary.
import type { EventDelivery } from '@buffcore/modules/events';
import type { JobDef } from '@buffcore/server';
import { publishChecks } from '../../../server.ts';

/** What the subscriber heard; a product would send it on (to a chat channel, through `outbound`). */
export const heard: EventDelivery[] = [];

export const announcePublished: JobDef = {
  name: 'extras.announce_published',
  on: 'content_published',
  async run(payload) {
    heard.push(payload as EventDelivery);
  },
};

export const needsSummary = publishChecks.add({
  'extras.needs_summary': async (_ctx, record) =>
    record.content.summary ? null : 'extras.errors.needsSummary',
});
