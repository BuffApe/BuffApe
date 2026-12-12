// The navigation editor's screen: the view wired to the navigation routes. It reads the menus of
// the language picked, keeps changes here until "Publish menus", then saves each changed menu at
// the revision it read; a save someone made meanwhile is refused, and the screen says so, drops
// that menu's changes, keeps the other menu's and reads again. "Make a menu" starts a language's
// own menus from the default language's, banner included. Pages to link to are the language's
// records (the first 100).
import { Banner, ErrorState, Loading, useAdmin, useDescribeError } from '@buffcore/admin-shell';
import { MENU_KEYS, MENU_MAX_LINKS } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useMemo, useState } from 'react';
import * as records from '../../access/contract.ts';
import * as c from './contract.ts';
import { LinkSheet } from './LinkSheet.tsx';
import { add, type EditLink, fromMenu, toMenu } from './links.ts';
import { type MenuKey, NavView } from './NavView.tsx';

type Edits = Partial<Record<MenuKey, EditLink[]>>;

export function NavScreen() {
  const t = useT();
  const { api } = useAdmin();
  const describe = useDescribeError();
  const [language, setLanguage] = useState<string>();
  const nav = useRoute(api, c.getNavigation, { query: language ? { locale: language } : {} });
  const pages = useRoute(api, records.listRecords, {
    query: { limit: 100, ...(language ? { locale: language } : {}) },
  });
  const save = useAction(api, c.updateNavigation, [c.getNavigation.path]);
  const [edits, setEdits] = useState<Edits>({});
  const [making, setMaking] = useState(false);
  const [adding, setAdding] = useState<MenuKey>();
  const [failed, setFailed] = useState<string | null>(null);
  const data = nav.data;
  const here = data?.locale ?? language ?? '';
  const own = (key: MenuKey) => data?.menus.find((m) => m.key === key && m.locale === here);
  const hasOwn = MENU_KEYS.some((key) => own(key));
  const fallback = data && !hasOwn && !making && here !== data.fallback ? data.fallback : undefined;
  /** The menu this language shows: its own, else the default language's. */
  const shown = (key: MenuKey) =>
    own(key) ?? data?.menus.find((m) => m.key === key && m.locale === data.fallback);
  // Local IDs are made once per read, so a link being renamed keeps its row.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `shown` reads only `data` and `here`
  const base = useMemo(
    () => ({
      top: fromMenu(shown('top')?.navigation),
      footer: fromMenu(shown('footer')?.navigation),
    }),
    [data, here],
  );
  const links = (key: MenuKey) => edits[key] ?? base[key];
  const targets = new Map(data?.targets.map((x) => [x.itemId, x]));
  const target = (link: EditLink) => {
    if (!link.itemId) return link.href ?? '';
    return targets.get(link.itemId)?.href ?? t('publish.admin.nav.notLive');
  };
  const choices = (pages.data?.items ?? []).map((r) => ({
    itemId: r.itemId,
    title: r.title,
    path: r.path,
  }));
  const publish = async () => {
    setFailed(null);
    const left: Edits = { ...edits };
    let saved = false;
    let key: MenuKey | undefined;
    try {
      for (key of MENU_KEYS) {
        const changed = edits[key] ?? (making ? base[key] : undefined);
        if (!changed) continue;
        await save.mutateAsync({
          body: {
            key,
            locale: here,
            revision: own(key)?.revision ?? null,
            navigation: toMenu(changed, shown(key)?.navigation),
          },
        });
        delete left[key];
        saved = true;
      }
    } catch (error) {
      setFailed(describe(error));
      // The refused menu goes on from what is saved now; the other keeps its changes.
      if (key) delete left[key];
    }
    setEdits(left);
    if (saved) setMaking(false);
    await nav.refetch();
  };
  if (nav.isPending) return <Loading />;
  if (nav.error || !data)
    return <ErrorState error={nav.error} onRetry={() => void nav.refetch()} />;
  return (
    <NavView
      languages={data.locales}
      language={here}
      onLanguage={(next) => {
        // Another language starts from what is saved there.
        setLanguage(next);
        setEdits({});
        setMaking(false);
      }}
      top={links('top')}
      footer={links('footer')}
      target={target}
      {...(fallback ? { fallback, onMake: () => setMaking(true) } : {})}
      dirty={making || Object.keys(edits).length > 0}
      publishing={save.isPending}
      onPublish={() => void publish()}
      onChange={(key, next) => setEdits((e) => ({ ...e, [key]: next }))}
      onAdd={(key) =>
        links(key).length >= MENU_MAX_LINKS
          ? setFailed(t('publish.admin.nav.full'))
          : setAdding(key)
      }
      state={failed ? <Banner tone="error">{failed}</Banner> : undefined}
      sheet={
        adding && (
          <LinkSheet
            pages={choices}
            onClose={() => setAdding(undefined)}
            onAdd={(link) => {
              setEdits((e) => ({ ...e, [adding]: add(links(adding), link) }));
              setAdding(undefined);
            }}
          />
        )
      }
    />
  );
}
