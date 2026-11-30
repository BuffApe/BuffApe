// The v0.5 Admin › Services views for prototype scenes (version D), with turning a service on or
// off asking first. Development only: exported through `@buffcore/admin-shell/prototype`.
import { ConfirmDialog } from '../../../components/ConfirmDialog.tsx';
import { type OffContext, useServiceConfirms } from './confirms.ts';
import { ServiceView, type ServiceViewProps } from './ServiceView.tsx';

export { ServicesView } from './ServicesView.tsx';
export type * from './types.ts';
export { ServiceView };

/** In a scene, the buttons do nothing. */
const noop = () => {};

/** A service's page asking before it is turned off (when on) or on (when off). */
export function ServiceAsking({ alone, production, ...page }: ServiceViewProps & OffContext) {
  const confirms = useServiceConfirms();
  const words = page.service.on
    ? confirms.off(page.service, { alone, production })
    : confirms.on(page.service);
  return (
    <ServiceView
      {...page}
      overlay={
        <ConfirmDialog
          title={words.title}
          changes={words.changes}
          ok={words.ok}
          {...(words.undo ? { undo: words.undo } : {})}
          {...(words.danger ? { danger: true } : {})}
          onOk={noop}
          onCancel={noop}
        />
      }
    />
  );
}
