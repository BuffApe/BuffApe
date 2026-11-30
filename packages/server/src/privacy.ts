/** Privacy (v0.5): what the `privacy.*` hooks exchange with the `privacy` module. */

/** A module's part of an account's export; `{}` when it holds nothing. */
export interface PrivacyExport {
  /** JSON files by their path in the ZIP, e.g. `{ 'notes/notes.json': rows }`. */
  json?: Readonly<Record<string, unknown>>;
  /** Stored files by their path in the ZIP: the storage key of each (e.g. processed uploads). */
  files?: Readonly<Record<string, string>>;
}

/** What a module leaves for after a deletion commits; `{}` when nothing. */
export interface PrivacyDeletion {
  /** Storage keys to remove once the database transaction has committed. */
  storageKeys?: readonly string[];
}

/**
 * How many days each kind of data is kept: BuffCore's finite defaults, overridden by the product.
 * Modules read their own keys; a product's modules may add theirs.
 */
export interface RetentionDays {
  sessionLog: number;
  aiPayloads: number;
  notifications: number;
  exports: number;
  events: number;
  audit: number;
  readonly [kind: string]: number;
}
