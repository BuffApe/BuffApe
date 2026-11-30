// Extensions: what is in the product, the library, an extension's page, adding one, an upgrade to a
// new BuffCore, and making an extension of one's own. The sample is BuffCore's own extensions with
// invented signals; the words around them come from the catalog.

/** Where people's data goes outside the product. */
export interface Place {
  to: string;
  host: string;
  what: string;
  /** The day the person approved it; none: a new place, still to approve. */
  approved?: string;
}

/** A new version of an extension in the product. */
export interface ExtUpdate {
  v: string;
  /** Waiting its 72 hours, or a security fix a person reviewed. */
  kind: 'wait' | 'security';
  /** The change that updates it, when the person made it. */
  change?: string;
  /** The day it was reviewed. */
  day?: string;
}

export interface ExtItem {
  id: string;
  name: string;
  by: string;
  /** What it does, in the extension's own words. */
  why: string;
  version: string;
  reviewed: string;
  /** What it adds. */
  sections: readonly string[];
  screens: readonly string[];
  /** What it reads and who sees it, in the extension's own words. */
  reads: string;
  roles: string;
  writes: string;
  ai: boolean;
  places: readonly Place[];
  /** Measured signals: never stars. */
  runs: number;
  errors: string;
  last: string;
  licence: string;
  /** In the product now. */
  added: boolean;
  /** In the prototype only (tried, not added). */
  tried?: boolean;
  price?: string;
  update?: ExtUpdate;
  /** Used by the upgrade page. */
  fit?: 'works' | 'update' | 'blocked';
  fitVersion?: string;
}

export interface ExtensionsSample {
  product: string;
  items: readonly ExtItem[];
  suggested: readonly { id: string; why: string }[];
  /** Once a day the product tells the catalog which versions it runs. */
  sharing: boolean;
}

export interface AddSample {
  /** The change that adds it, and its name. */
  change: string;
  /** The step the agent runs. */
  command: string;
}

export interface UpgradeSample {
  change: string;
  from: string;
  to: string;
  /** Who builds it. */
  coder: string;
  steps: readonly {
    state: 'done' | 'now' | 'next' | 'wait';
    key: 'plan' | 'pre' | 'rehearse' | 'build' | 'merge';
  }[];
  /** What the new version changes here: the rules it rewrites, in the notes' own words. */
  notes: readonly string[];
  /** The extension that blocks it, and what happens. */
  blocked?: { id: string; v: string; by: string; fixIn: string; remove: boolean };
}

export interface AuthorSample {
  id: string;
  name: string;
  by: string;
  line: string;
  version: string;
  /** What its manifest adds. */
  adds: readonly {
    icon: 'layers' | 'file-text' | 'send' | 'clock' | 'monitor' | 'smartphone' | 'eye';
    kind: string;
    text: string;
  }[];
  grant: readonly { kind: 'reads' | 'writes' | 'sends' | 'outside' | 'ai'; text: string }[];
  /** Sample products it plays in: scenes of the playground's real app. */
  samples: readonly { name: string; scene: string }[];
  checks: readonly string[];
  tests: number;
}
