import type { DrawPlaceId } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { type HostPart, placeApproval, plainSubject, usePlaces } from '../../app/places.ts';
import { TwoColumns } from '../loop/parts.tsx';

/**
 * No context or no parts means no elements, spacing or copy. A place with a subject passes it to
 * every part as plain JSON, after the value parts already receive.
 */
export function Place({
  id,
  passed,
  subject,
}: {
  id: DrawPlaceId;
  passed?: unknown;
  subject?: unknown;
}) {
  const host = usePlaces();
  const railIds = new Set(id === 'page' ? host?.rail?.entries.map((entry) => entry.id) : []);
  // Host rail entries draw as rail rows (HostRailEntries); only other page parts are links here.
  const parts = host?.parts?.[id]?.filter((part) => !railIds.has(part.id));
  if (!host || !parts?.length) return null;
  if (id === 'page' || id.startsWith('tabs:')) return <PartLinks id={id} parts={parts} />;
  const plain = plainSubject(subject);
  // A place without a subject draws with the two values parts have always received.
  const value = passed ?? placeApproval(id, host.state);
  const Wrapper = id === 'chat.end' ? 'li' : 'div';
  return parts.map((part) => (
    <Wrapper key={part.id} data-studio-place={id} data-host-part={part.id}>
      {part.label && (
        <Badge>
          <span translate="no">{part.label}</span>
        </Badge>
      )}
      {plain === undefined ? part.draw(host.state, value) : part.draw(host.state, value, plain)}
    </Wrapper>
  ));
}

/** Work and the served release have no side column until a host adds one. */
export function WithHostSide({ id, children }: { id: DrawPlaceId; children: ReactNode }) {
  const host = usePlaces();
  if (!host?.parts?.[id]?.length) return children;
  return <TwoColumns main={children} side={<Place id={id} />} />;
}

function PartLinks({ id, parts }: { id: DrawPlaceId; parts: readonly HostPart[] }) {
  const t = useT();
  const host = usePlaces();
  if (!host) return null;
  const tabs = id.startsWith('tabs:');
  return (
    <div data-studio-place={id} role={tabs ? 'tablist' : undefined}>
      {tabs && (
        <Button role="tab" aria-selected={!host.selected} onClick={() => host.select()}>
          {t(`studio.frame.page.${host.page}`)}
        </Button>
      )}
      {parts.map((part) => (
        <Button
          key={part.id}
          role={tabs ? 'tab' : undefined}
          aria-selected={
            tabs ? host.selected?.id === part.id && host.selected.place === id : undefined
          }
          aria-current={!tabs && host.selected?.id === part.id ? 'page' : undefined}
          onClick={() => host.select(id, part.id)}
        >
          <Badge>
            <span translate="no">{part.label ?? part.id}</span>
          </Badge>
        </Button>
      ))}
    </div>
  );
}

/** Host pages and tabs use the same main area as the studio's own pages. */
export function HostPage({ children }: { children: ReactNode }) {
  const host = usePlaces();
  const selected = host?.selected;
  const part = selected && host.parts?.[selected.place]?.find((part) => part.id === selected.id);
  if (!host || !part) return children;
  return (
    <>
      {selected?.place.startsWith('tabs:') && <Place id={selected.place} />}
      <div data-host-part={part.id}>
        {part.label && (
          <Badge>
            <span translate="no">{part.label}</span>
          </Badge>
        )}
        {part.draw(host.state)}
      </div>
    </>
  );
}
