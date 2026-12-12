---
name: ape-content-hooks
description: "Content hooks: act when a record is published, unpublished, scheduled or deleted, and check a draft before it goes live. Use when publishing triggers something or needs a rule."
---

# React to publishing, and check before it

`@buffcore/publish` emits a record's events in the transaction of each write, and runs the product's checks before every publish. `@buffcore/publish`'s README is the guide.

1. **Pick the module:** a module of your product (the `ape-add-module` skill), in `apps/api/src/modules/<key>/`.
2. **Act on an event** with a subscriber (the `ape-add-event` skill): a job with `on: 'content_published'` in the manifest's `jobs`. The events are `content_published` (`version`, `set`, `first`, `scheduled`, `moved`), `content_unpublished`, `content_scheduled` (`cleared`, set when a person, a save or the schedule's job clears a schedule; the job adds `reason`: `refused`, `stale` or `no_revision`), `content_rolled_back` and `content_deleted`, each about a `content_item` (`event.subject.id`); read its kind, path and locale with `getRecord(ctx.app, ctx.em, event.subject.id)` from `@buffcore/publish`. The record may be deleted before the job runs: `getRecord` then throws `not_found`, so treat that as nothing to do. On `content_deleted` the item is gone: act on `event.subject.id` and its props (`first_published`) alone, never `getRecord`. The job runs after the write commits and again when it fails, so make it safe to run twice, and reach outside hosts only through `outbound`.
3. **Check before publish** with `publishChecks` from `@buffcore/publish`, keyed `<key>.<name>`: an async function `(ctx, record)` that returns nothing to let it go on, or a message key of the module's catalog to refuse. `record` holds `itemId`, `kind`, `locale`, `content` (the draft: title, path, summary, fields, body) and `live`. Every publish meets it: a person's, a machine's and the schedule's.
4. **What a check can and can't do:** it runs inside the publish's transaction and holds the record's lock while it runs, so keep it fast: read the database through `ctx.em`, and make no network calls. It runs in a savepoint that is always rolled back, so what it writes through `ctx.em` is undone; writes through another connection or the network are not. It only refuses: never publish its own record from it. The editor sees `publish_refused` with the reason in their language. Rolling a record back skips the checks, by design: it is the emergency revert.
5. **Test it:** publish a record and run the subscriber with `drainJobs` from `@buffcore/modules/testing`; publish one the check refuses and read the reason. A check meets every publish, the product's existing tests' too: give their records what it asks for (a summary, here), or they fail with `publish_refused`.

## Example: announce each publish, and refuse a page without a summary

```ts
// apps/api/src/modules/extras/hooks.ts
import type { EventDelivery } from '@buffcore/modules/events';
import { getRecord, publishChecks } from '@buffcore/publish';
import { isAppError, type JobDef } from '@buffcore/server';

export const announcePublished: JobDef = {
  name: 'extras.announce_published',
  on: 'content_published',
  async run(payload, ctx) {
    const event = payload as EventDelivery;
    if (!event.subject) return;
    // Deleted since it published: nothing to announce.
    const record = await getRecord(ctx.app, ctx.em, event.subject.id).catch((error: unknown) => {
      if (isAppError(error) && error.code === 'not_found') return null;
      throw error;
    });
    if (!record) return;
    // send record.path on, e.g. to a chat channel through outbound(ctx)
  },
};

export const forgetDeleted: JobDef = {
  name: 'extras.forget_deleted',
  on: 'content_deleted',
  async run(payload, ctx) {
    const event = payload as EventDelivery; // the item is gone: only event.subject.id and props
    if (!event.subject) return;
    // e.g. remove what you kept about it: by event.subject.id, in ctx.em
  },
};

export const needsSummary = publishChecks.add({
  'extras.needs_summary': async (_ctx, record) =>
    record.content.summary ? null : 'extras.errors.needsSummary',
});
// manifest.ts: jobs: [announcePublished, forgetDeleted], contributes: [needsSummary],
// catalog: { en: { 'extras.errors.needsSummary': 'Add a summary before publishing.' }, … }
```

## Done when

- A publish queues the subscriber, and it runs.
- A publish the check refuses answers `publish_refused` with the reason, and nothing goes live.
- `pnpm check` passes, with no change inside `@buffcore/publish` or a piece.
