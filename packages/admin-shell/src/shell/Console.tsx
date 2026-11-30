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
import { useAdmin } from '../admin-context.ts';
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

/** `/` is the Overview for those who may open it; the rest go to their first screen (`first`). */
function buildRouter(screens: readonly PlacedScreen[], first: PlacedScreen | undefined) {
  const rootRoute = createRootRoute({
    component: () => <Shell screens={screens} />,
    notFoundComponent: NotFound,
  });
  const index = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    ...(first?.path === '/'
      ? { component: () => <ScreenHost screen={first} /> }
      : {
          beforeLoad: () => {
            if (first) throw redirect({ to: first.path } as never);
          },
        }),
  });
  const children = screens
    .filter((s) => s.path !== '/')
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
  return createRouter({ routeTree: rootRoute.addChildren([index, ...children, yours]) });
}

/** The console for the signed-in operator. */
export function Console({ screens }: { screens: readonly PlacedScreen[] }) {
  const { me } = useAdmin();
  const first = screens.find((s) => opens(me, s)) ?? screens[0];
  const router = useMemo(() => buildRouter(screens, first), [screens, first]);
  return <RouterProvider router={router} />;
}
