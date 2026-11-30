// Shows one screen: checks the operator's role, reports a crash, and offers a retry.
import { useT } from '@buffcore/i18n/react';
import { Component, type ReactNode, useMemo } from 'react';
import { useAdmin } from '../admin-context.ts';
import { Button } from '../components/Button.tsx';
import { Page, ScreenContext } from '../components/Page.tsx';
import { EmptyState } from '../components/states.tsx';
import { opens, type PlacedScreen } from '../registry.ts';
import { useNeedsRole } from './useNeedsRole.ts';

class ScreenErrorBoundary extends Component<
  {
    report: (error: unknown) => void;
    fallback: (retry: () => void) => ReactNode;
    children: ReactNode;
  },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    this.props.report(error);
  }
  override render() {
    return this.state.failed
      ? this.props.fallback(() => this.setState({ failed: false }))
      : this.props.children;
  }
}

export function ScreenHost({ screen }: { screen: PlacedScreen }) {
  const t = useT();
  const { me, api, release } = useAdmin();
  const needsRole = useNeedsRole();
  const info = useMemo(
    () => ({
      // A screen on its own (no section title, or one named as its section) needs no crumbs: its
      // title says where it is.
      crumbs:
        screen.section.label && t(screen.section.label) !== t(screen.label)
          ? [t(screen.section.label), t(screen.label)]
          : [],
      title: t(screen.label),
      audit: Boolean(screen.audit),
    }),
    [t, screen],
  );
  const Screen = screen.screen;
  return (
    <ScreenContext.Provider value={info}>
      {opens(me, screen) ? (
        <ScreenErrorBoundary
          key={screen.id}
          report={(error) => void api.reportError('admin', error, screen.id, release)}
          fallback={(retry) => (
            <Page>
              <EmptyState icon="triangle-alert" title={t('admin.crash.title')}>
                {t('admin.crash.body')}
              </EmptyState>
              <div>
                <Button variant="secondary" icon="refresh-cw" onClick={retry}>
                  {t('admin.common.retry')}
                </Button>
              </div>
            </Page>
          )}
        >
          <Screen />
        </ScreenErrorBoundary>
      ) : (
        <Page>
          <EmptyState icon="lock" title={t('admin.access.title')}>
            {!screen.shown && needsRole(screen)}
          </EmptyState>
        </Page>
      )}
    </ScreenContext.Provider>
  );
}
