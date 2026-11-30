// Rights in an account (W9) as the console shows them: who can do what, and what each role
// gives. Props in, UI out; the wiring reads them from `GET /v1/accounts/:accountId/rights`, with
// the actions' titles, the people's names and the parts' names beside them.

export type RightsTab = 'people' | 'roles';

/** An action a right can give, in the reader's language, with the area it belongs to. */
export interface RightsAction {
  key: string;
  title: string;
  /** Its package, as people read it (e.g. "Projects"). */
  group: string;
}

/** A role in the account: Owner (every right), a preset (perhaps changed here), or its own. */
export interface RightsRole {
  key: string;
  title: string;
  actions: readonly string[];
  preset: boolean;
  edited: boolean;
}

/** A part of the account a right can be given on (BuffApe: a project), with its name. */
export interface RightsPart {
  type: string;
  id: string;
  title: string;
}

/** A single right: an action's key or a role's, on the whole account or on one part. */
export interface PersonRight {
  gives: string;
  part?: { type: string; id: string };
}

export interface RightsPerson {
  userId: string;
  name: string;
  /** Their role on the whole account. */
  role: string;
  rights: readonly PersonRight[];
}

/** A person's rights as they are being changed: their role, and their single rights. */
export interface RightsDraft {
  role: string;
  rights: readonly PersonRight[];
}

/** A right being added: what it gives, and where (`''` the whole account, else `type:id`). */
export interface AddingRight {
  gives: string;
  where: string;
}

export interface RightsData {
  tab: RightsTab;
  actions: readonly RightsAction[];
  /** Owner first, then the presets, then the account's own. */
  roles: readonly RightsRole[];
  people: readonly RightsPerson[];
  parts: readonly RightsPart[];
  /** The signed-in person, marked "You". */
  selfId: string;
}
