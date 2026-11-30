// What an account's v0.5 tabs show: the shapes the views take. The routes (S2 devices, S4 consent,
// S6a messages, S8 privacy) return their own records; the container (S16) maps them to these,
// putting names where the records hold IDs: a person, a profile and a device always show by name.

/** A device in profile mode, paired to the account. */
export interface DeviceRow {
  id: string;
  /** The name a member gave it. */
  name: string;
  /** The names of the profiles it may act as. */
  profiles: readonly string[];
  pairedAt: string;
  /** The member who set it up, by name. */
  pairedBy: string;
  /** Its last request; null when it hasn't been used since pairing. */
  lastSeenAt: string | null;
}

/** One consent record. Kinds and methods are the product's, shown by the product's names. */
export interface ConsentRow {
  id: string;
  /** The kind's name. */
  kind: string;
  /** The profile's name, when the kind is about one. */
  profile: string | null;
  /** The verification method's name. */
  method: string;
  /** The legal text's version, and the language it was read in. */
  textVersion: number;
  textLocale: string;
  /** The member who gave it, by name. */
  givenBy: string;
  givenAt: string;
  /** When it was withdrawn, and by whom; null while it stands. */
  withdrawnAt: string | null;
  withdrawnBy: string | null;
}

export type PrivacyStatus =
  | 'running' // an export being made
  | 'ready' // an export to download, until `until`
  | 'expired' // an export past its days, its file gone
  | 'failed' // an export that couldn't be made, with why
  | 'held' // a deletion waiting out its hold, until `until`
  | 'cancelled' // a deletion cancelled during its hold
  | 'done'; // a deletion carried out

/** An export or a deletion, of the account or one profile. */
export interface PrivacyRequestRow {
  id: string;
  type: 'export' | 'delete';
  /** The whole account, or one of its profiles. */
  about: 'account' | 'profile';
  /** The profile's name; null for the account, or once the profile is deleted. */
  profile: string | null;
  /** Who asked, by name: a member (from the app) or an operator (from People). */
  askedBy: string;
  askedAt: string;
  status: PrivacyStatus;
  /** Ready: the file is kept until then. Held: the deletion happens then. Done, cancelled,
   * failed or expired: when that happened. Null while running. */
  until: string | null;
  /** Why an export failed. */
  reason: string | null;
}

export type MessageChannel = 'email' | 'push' | 'in-app';

export type MessageStatus =
  | 'queued' // waiting for the send job: never shown as sent
  | 'sent' // handed to the provider; no delivery event yet
  | 'delivered'
  | 'bounced'
  | 'failed' // with the provider's reason
  | 'held' // push held for quiet hours, until `heldUntil`
  | 'no-service'; // not sent: no service of the channel is on

/** One message on one channel: the delivery log's row. Email and push rows keep no body. */
export interface MessageRow {
  id: string;
  /** The notification kind's name in the reader's language, never its key. */
  label: string;
  channel: MessageChannel;
  /** The recipient, by name: a member, or a device. */
  to: string;
  locale: string;
  at: string;
  status: MessageStatus;
  /** The provider's reason, when it failed or bounced. */
  reason: string | null;
  heldUntil: string | null;
  /** An in-app message's title as sent; null on email and push. */
  title: string | null;
}
