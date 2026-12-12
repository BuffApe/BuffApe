// The signed-in console: routes from the registered screens.

import { useT } from '@buffcore/i18n/react';
import {
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  redirect,
} from '@tanstack/react-router';
import { useMemo } from 'react';
import { consoleHome, useAdmin } from '../admin-context.ts';
import { Page, ScreenContext } from '../components/Page.tsx';
import { opens, type PlacedScreen } from '../registry.ts';
import { YOUR_SIGN_IN_PATH, YourSignInScreen } from '../screens/your-sign-in/YourSignInScreen.tsx';
import { ScreenHost } from './ScreenHost.tsx';
import { Shell } from './Shell.tsx';

/** Every operator's own sign-in, from the operator menu: no rail entry, no role. */
function YourSignIn() {
  const t = useT();
  return (
    <ScreenContext.Provider value={{ crumbs: [], title: t('admin.you.title'), audit: false }}>
      <YourSignInScreen />
    </ScreenContext.Provider>
  );
}

function NotFound() {
  const t = useT();
  return (
    <ScreenContext.Provider value={{ crumbs: [], title: t('admin.notFound.title'), audit: false }}>
      <Page>
        <p style={{ margin: 0 }}>{t('admin.notFound.body')}</p>
      </Page>
    </ScreenContext.Provider>
  );
}

/**
 * The console's start (`home`: `/`, or `/app` when a package answers the product's root) is the
 * Overview for those who may open it; the rest go to their first screen (`first`). Inside the
 * console `/` goes the same way when the start is `/app`.
 */
function buildRouter(
  screens: readonly PlacedScreen[],
  first: PlacedScreen | undefined,
  home: string,
) {
  const rootRoute = createRootRoute({
    component: () => <Shell screens={screens} />,
    notFoundComponent: NotFound,
  });
  const toFirst = {
    beforeLoad: () => {
      if (first) throw redirect({ to: first.path } as never);
    },
  };
  const start = createRoute({
    getParentRoute: () => rootRoute,
    path: home,
    ...(first?.path === home ? { component: () => <ScreenHost screen={first} /> } : toFirst),
  });
  const bare =
    home === '/' ? [] : [createRoute({ getParentRoute: () => rootRoute, path: '/', ...toFirst })];
  const children = screens
    .filter((s) => s.path !== home && s.path !== '/')
    .map((s) =>
      createRoute({
        getParentRoute: () => rootRoute,
        path: s.path,
        component: () => <ScreenHost screen={s} />,
      }),
    );
  const yours = createRoute({
    getParentRoute: () => rootRoute,
    path: YOUR_SIGN_IN_PATH,
    component: YourSignIn,
  });
  return createRouter({ routeTree: rootRoute.addChildren([start, ...bare, ...children, yours]) });
}

/** The console for the signed-in operator. */
export function Console({ screens }: { screens: readonly PlacedScreen[] }) {
  const { me, product } = useAdmin();
  const first = screens.find((s) => opens(me, s)) ?? screens[0];
  const home = consoleHome(product);
  const router = useMemo(() => buildRouter(screens, first, home), [screens, first, home]);
  return <RouterProvider router={router} />;
}
