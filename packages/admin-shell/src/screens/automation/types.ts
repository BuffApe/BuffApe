// What Automation › Dials and Playbooks show (v0.6, version P2): the shapes their views take. The
// containers read the dials (S15) and the playbooks (S3), putting a person's name where a record
// holds their ID; the views show only what those routes answer.

/** A dial in v0.6: Off refuses, Draft waits for a person to edit and send, Ask first to approve. */
export type Dial = 'off' | 'draft' | 'ask_first';
export const DIALS: readonly Dial[] = ['off', 'draft', 'ask_first'];

/** One action that machines and agents may ask for, and its dial. */
export interface DialRow {
  /** `<module>.<name>`: the dial's key. */
  key: string;
  /** What it does, in the reader's language (the route's description or its catalog title). */
  action: string;
  risk: 'low' | 'high';
  /** Access changes and the like: always a person's to approve. */
  alwaysHuman: boolean;
  dial: Dial;
  /** The last change, by name; null while it stands at its default (high: Draft, low: Ask first). */
  changed: { by: string; at: string } | null;
  /** What people did with its drafts in the last 30 days: the dial's record. */
  records: { approved: number; edited: number; rejected: number };
}

/** One playbook: a Markdown file in the product's playbooks folder (S3's `PlaybookRow`). */
export interface PlaybookRow {
  /** Its area: the file's name without `.md`, also its MCP prompt's name. */
  key: string;
  /** Its first heading, else its area. */
  title: string;
}

export interface PlaybookDetail extends PlaybookRow {
  /** The Markdown, as written. */
  body: string;
}
