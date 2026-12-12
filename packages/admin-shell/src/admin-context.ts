import type { SignInConfig } from '@buffcore/config';
import {
  CONSOLE_HOME_AT_ROOT,
  type ContentItemDetail,
  type ContentVersionState,
} from '@buffcore/contracts/content';
import type { Me } from '@buffcore/contracts/identity';
import type { InboxItem } from '@buffcore/contracts/inbox';
import type { Client } from '@buffcore/sdk';
import type { Theme } from '@buffcore/tokens';
import { type ComponentType, createContext, useContext } from 'react';
import type { Environment } from './components/EnvBadge.tsx';
import type { ApprovalEvidenceProps } from './screens/approvals/types.ts';

/** What the console knows about the product: its `buffcore.config.ts`. */
export interface ProductInfo {
  name: string;
  /** Human name on sign-in; the product key is the fallback when none is supplied. */
  displayName?: string;
  buffcore: string;
  platforms: readonly string[];
  locales: readonly string[];
  features: readonly string[];
  /** How operators sign in: passkeys beside the password, or required (`signIn.operators`). */
  signIn?: SignInConfig | undefined;
  /** The package answering the product's root (`root`, e.g. `site`): the console opens at `/app`. */
  root?: string | undefined;
}

/** Where the console opens: `/`, or `/app` when a package answers the product's root. */
export const consoleHome = (product: Pick<ProductInfo, 'root'>): `/${string}` =>
  product.root ? CONSOLE_HOME_AT_ROOT : '/';

export type Mode = 'system' | 'light' | 'dark' | 'contrast';

/** The saved rail choice wins; only an unsaved phone starts folded. */
export const railStartsCollapsed = (saved: string | null, narrow: boolean): boolean =>
  saved === 'collapsed' || (saved === null && narrow);

/** The console's settings for this operator and, in development, the builder's switches. */
export interface Prefs {
  mode: Mode;
  setMode: (mode: Mode) => void;
  locale: string;
  setLocale: (locale: string) => void;
  locales: readonly string[];
  theme: Theme;
  setTheme: (key: string) => void;
  themes: readonly Theme[];
  railCollapsed: boolean;
  setRailCollapsed: (collapsed: boolean) => void;
}

/**
 * What a kind's `Render` gets: the content, and which item and version it is, so a product can
 * point `PreviewFrame` at a draft's set (`version.setId` while `version.state` is `draft`).
 */
export interface ContentKindRenderProps {
  content: unknown;
  /** The item: its key and language. */
  item?: { key: string; locale: string };
  /** The version shown. `setId` is the set it is in, if any. */
  version?: { id: string; versionNo: number; state: ContentVersionState; setId: string | null };
}

/** What a product's `Edit` page gets (see `ContentKindView.Edit`). */
export interface ContentKindEditProps {
  item: ContentItemDetail;
  /** What the edit starts from: the draft's content, else what is live. */
  content: unknown;
  onSave: (content: Record<string, unknown>) => void;
  /** Why the last save was refused: the server's message and the fields it names. */
  problem?: { message: string; issues?: readonly { path: string; message: string }[] } | undefined;
  onCancel: () => void;
}

/** How the console shows one content kind (a kind a module declares in `contentKinds`). */
export interface ContentKindView {
  /** A translation key. */
  label: string;
  /**
   * A translation key: what publishing does to people, in the approve dialog. The default says
   * "People using the app get these versions as soon as you approve." (a design is not shown to people).
   */
  publishNote?: string;
  /** Shows one version's content; the console shows its JSON when absent. */
  Render?: ComponentType<ContentKindRenderProps>;
  /**
   * Shows a version and the live one together, in its own layout (e.g. screenshots of screens,
   * scene by scene). Set review uses it instead of two `Render`s side by side. It gets the item and
   * the version shown, as `Render` does, so it can read what belongs to the version's set.
   */
  Compare?: ComponentType<
    {
      content: unknown;
      live?: { versionNo: number; content: unknown } | undefined;
    } & Omit<ContentKindRenderProps, 'content'>
  >;
  /**
   * Edits a draft the product's way: the whole page Content › Items opens for "Edit draft" (build
   * it with `Page`), in place of the JSON editor. `onSave` asks the operator, then saves; the
   * server checks the content against the kind's schema, and `problem` says what doesn't fit.
   * A saved draft takes the operator back to the item.
   */
  Edit?: ComponentType<ContentKindEditProps>;
}

/** A tab on a People detail screen. The screen gets the account's or profile's ID. */
export interface PeopleTab {
  key: string;
  /** A translation key. */
  label: string;
  screen: ComponentType<{ id: string }>;
}

/** The product's tabs on the People screens: an account's, and a profile's (when `profiles` is on). */
export interface PeopleTabs {
  accountTabs?: readonly PeopleTab[];
  profileTabs?: readonly PeopleTab[];
}

/** What a product's inbox panel gets: the item, as the inbox reads it. */
export interface InboxPanelProps {
  item: InboxItem;
}

/**
 * How the console shows one inbox kind the product's modules open (`createAdmin({ inboxKinds })`),
 * e.g. `flag`: its `Panel` shows the moment in context on the item's page, beside BuffCore's facts
 * and decision (v0.6). A kind of the product's own gets its `Panel` under the item's facts. A panel
 * acts through the product's routes (which close the item with `resolveByRef`) with
 * `useAction(api, route)`: a success re-reads every query, so the page shows the item as it is now.
 */
export interface InboxKindView {
  Panel: ComponentType<InboxPanelProps>;
}

/** A product's panel on the Overview (`createAdmin({ overview })`), e.g. a tutoring app's Learning. */
export interface OverviewPanel {
  key: string;
  /** A translation key: the panel's title. */
  title: string;
  Panel: ComponentType;
}

export interface AdminContextValue {
  api: Client;
  product: ProductInfo;
  environment: Environment;
  release?: string;
  /** Where the product's app runs, for the embedded preview. */
  appUrl?: string;
  contentKinds: Readonly<Record<string, ContentKindView>>;
  people: Required<PeopleTabs>;
  inboxKinds: Readonly<Record<string, InboxKindView>>;
  approvalEvidence?: Readonly<Record<string, ComponentType<ApprovalEvidenceProps>>>;
  overview: readonly OverviewPanel[];
  /** The signed-in operator (set once signed in). */
  me: Me;
  signOut: () => Promise<void>;
}

export const AdminContext = createContext<AdminContextValue | null>(null);
export const PrefsContext = createContext<Prefs | null>(null);

/** The API client, the product, and the signed-in operator: for product screens. */
export function useAdmin(): AdminContextValue {
  const value = useContext(AdminContext);
  if (!value) throw new Error('useAdmin() works only inside the admin console');
  return value;
}

export function usePrefs(): Prefs {
  const value = useContext(PrefsContext);
  if (!value) throw new Error('usePrefs() works only inside the admin console');
  return value;
}

/** Read and write a small setting in this browser. Never throws. */
export const stored = {
  get(key: string): string | null {
    try {
      return globalThis.localStorage?.getItem(`ape.admin.${key}`) ?? null;
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      globalThis.localStorage?.setItem(`ape.admin.${key}`, value);
    } catch {
      // private mode or storage off: the setting lasts for this visit only
    }
  },
};
