import type { FlagSeverity } from '@buffcore/contracts/inbox';
import { type Ctx, hookPoint, registry } from '@buffcore/server';

/**
 * The inbox's registry and hook point (the kernel contract §4): its kinds are open to packages
 * (`safety` adds `flag`), and a report that lands in Support is told to whoever answers.
 */

/** An item just opened, as its kind's `opened` hears of it. */
export interface OpenedItem {
  id: string;
  displayId: string;
  severity: FlagSeverity | null;
}

/** One message, oldest first in a conversation; `at` is ISO. */
export interface ConversationMessage {
  id: string;
  from: 'contact' | 'team';
  text: string;
  at: string;
}

/** The extension keeps the messages and offers the action that sends a reply. */
export interface ConversationDef {
  messages(ctx: Ctx, item: { id: string; ref: string }): Promise<ConversationMessage[]>;
  /** `<key>.<name>`, taking `{ params: { itemId }, body: { text } }`. */
  reply: string;
  holds: readonly string[];
}

/** A kind of item a package adds: `inboxKinds.add({ flag: { audited: true, opened } })`. */
export interface InboxKindDef {
  conversation?: ConversationDef;
  /** Opening one is an audited read: its detail or note can be about a person. */
  audited?: boolean;
  /**
   * Told in the transaction that opened an item of this kind, whoever opened it (`safety` pages
   * the Owners about a flag once it commits).
   */
  opened?: (ctx: Ctx, item: OpenedItem) => Promise<void>;
}

export const inboxKinds = registry<InboxKindDef>('inbox.kinds');

type Reported = (ctx: Ctx, report: { reportId: string; itemId: string }) => Promise<void>;

/**
 * A report landed in Support, in its transaction (`ctx.em`): `automation` queues its drafted
 * reply. A failing answer fails the report. A report that landed as a flag isn't told here.
 */
export const onReport = hookPoint<Reported>('inbox.onReport', 'all');

type Messaged = (ctx: Ctx, message: { itemId: string }) => Promise<void>;

/** A contact wrote: answers run in the transaction that stored the message. */
export const onMessage = hookPoint<Messaged>('inbox.onMessage', 'all');

/** Ask for a reply draft after storing a contact's message, using the caller's transaction. */
export async function askForDraft(ctx: Ctx, itemId: string): Promise<void> {
  await onMessage.call(ctx.app, ctx, { itemId });
}
