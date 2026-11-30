import { NOTIFICATION_RECIPIENTS } from '@buffcore/contracts/notifications';
import { PUSH_TOKEN_KINDS } from '@buffcore/contracts/push';
import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';

/**
 * A push token and who it reaches: a member or an operator (by user) or a device in profile mode.
 * Its kind says which service sends it. A token belongs to whoever registered it last, so a phone
 * turned into profile mode stops getting the member's messages. A provider's "dead" answer
 * deletes it.
 */
export const PushToken = defineEntity({
  name: 'PushToken',
  tableName: 'push_tokens',
  uniques: [{ properties: ['kind', 'value'] }],
  indexes: [{ properties: ['recipientKind', 'recipientId'] }],
  properties: {
    id: primaryId(),
    kind: p.enum(PUSH_TOKEN_KINDS),
    /** The native token, or a `web` kind's subscription as JSON. */
    value: p.text(),
    recipientKind: p.enum(NOTIFICATION_RECIPIENTS),
    /** A user (a member or an operator) or a device. */
    recipientId: p.uuid(),
    /** A device's account, for privacy; none for a person. */
    accountId: p.uuid().nullable().index(),
    createdAt: p.datetime().onCreate(() => new Date()),
    updatedAt: p
      .datetime()
      .onCreate(() => new Date())
      .onUpdate(() => new Date()),
  },
});
// A token is an address: it reaches one phone or browser.
markSensitive('PushToken', { value: 'contact' });
