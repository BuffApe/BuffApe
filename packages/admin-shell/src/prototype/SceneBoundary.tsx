import { useT } from '@buffcore/i18n/react';
import { Component, type ReactNode, Suspense } from 'react';
import { EmptyState, Loading } from '../components/states.tsx';
import { SceneSignal } from './SceneSignal.tsx';

class ContentBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Both boundaries own the view and its sibling signal; fallbacks never report ready. */
export function SceneBoundary({ children, sceneKey }: { children: ReactNode; sceneKey: string }) {
  const t = useT();
  return (
    <ContentBoundary
      fallback={
        <>
          <SceneSignal sceneKey={sceneKey} status="failed" />
          <EmptyState title={t('admin.crash.title')} />
        </>
      }
    >
      <Suspense
        fallback={
          <>
            <SceneSignal sceneKey={sceneKey} status="loading" />
            <span hidden data-prototype-pending />
            <Loading />
          </>
        }
      >
        {children}
      </Suspense>
    </ContentBoundary>
  );
}
