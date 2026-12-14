import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { Choice } from '../../../components/Choice.tsx';
import { Page } from '../../../components/Page.tsx';
import { Panel } from '../../../components/Panel.tsx';
import { TextField } from '../../../components/TextField.tsx';
import { RunBadge, RunResult } from '../../CommandRow.tsx';
import type { CommandRun, ServerForm } from '../../types.ts';
import { Place, WithHostSide } from '../frame/Place.tsx';
import { Row, Stack } from '../work/parts.tsx';
import { ReleasePrerequisites } from './ReleasePrerequisites.tsx';
import {
  formKey,
  type ReleaseFacts,
  releasePrerequisites,
  settled,
  validAddress,
  validDestination,
} from './release-prerequisites.ts';

export interface ServedReleaseProps {
  release: ReleaseFacts;
  needsRight?: 'release';
  server?: ServerForm;
  onServer?: (server: ServerForm) => void;
  onRun?: (id: string, server: ServerForm) => unknown;
  onReleases?: () => void;
  /** The app icon card, drawn under where the release goes; unset draws none. */
  icon?: ReactNode;
}

const actionStyle = {
  whiteSpace: 'normal',
  height: 'auto',
  minBlockSize: 'var(--control-lg)',
  maxInlineSize: '100%',
  paddingBlock: 'var(--space-3)',
} as const;

function DestinationFields({
  server,
  onServer,
}: {
  server: ServerForm;
  onServer?: (server: ServerForm) => void;
}) {
  const t = useT();
  return (
    <>
      <TextField
        label={t('workbench.server.destination')}
        help={t('workbench.server.destinationHelp')}
        value={server.destination}
        mono
        onChange={(destination) => onServer?.({ ...server, destination })}
      />
      <Choice
        label={t('workbench.server.addressKind')}
        value={server.addressKind}
        options={[
          {
            value: 'domain',
            label: t('workbench.server.domain'),
            help: t('workbench.server.domainHelp'),
          },
          {
            value: 'network',
            label: t('workbench.server.network'),
            help: t('workbench.server.networkHelp'),
          },
        ]}
        onChange={(addressKind) => onServer?.({ ...server, addressKind })}
      />
      <TextField
        label={t('workbench.server.address')}
        value={server.address}
        mono
        error={
          server.address && !validAddress(server) ? t('studio.release.reason.invalid') : undefined
        }
        onChange={(address) => onServer?.({ ...server, address })}
      />
    </>
  );
}

interface DecisionProps {
  statusKey: string;
  reason?: string;
  blocked: boolean;
  busy: boolean;
  deploy?: CommandRun;
  onApprove: () => void;
}

/** The destination fields and the person's review of them. */
function DestinationPanel({
  server,
  onServer,
  busy,
  onReview,
}: {
  server: ServerForm;
  onServer?: (server: ServerForm) => void;
  busy: boolean;
  onReview: () => void;
}) {
  const t = useT();
  return (
    <Panel title={t('studio.later.rel.where')}>
      <Stack>
        <DestinationFields server={server} onServer={onServer} />
        <Row>
          <Button
            variant="secondary"
            size="lg"
            style={actionStyle}
            disabled={!validDestination(server.destination) || !validAddress(server) || busy}
            onClick={onReview}
          >
            {t('studio.release.reviewButton')}
          </Button>
        </Row>
      </Stack>
    </Panel>
  );
}

/** One review and one decision per exact form; any edit, even undone, starts over. */
function useDecision(server: ServerForm) {
  const [reviewed, setReviewed] = useState<string>();
  const [pending, setPending] = useState(false);
  const [decided, setDecided] = useState<string>();
  const key = formKey(server);
  // Reset during render so edits through any owner invalidate a review, including edit then undo.
  const [previous, setPrevious] = useState(key);
  if (key !== previous) {
    setPrevious(key);
    setReviewed(undefined);
    setDecided(undefined);
  }
  return {
    reviewed: reviewed === key && previous === key,
    pending,
    decided: decided === key,
    review: () => {
      setReviewed(key);
      setDecided(undefined);
    },
    decide: async (send?: () => unknown) => {
      setPending(true);
      setDecided(key);
      try {
        await send?.();
      } finally {
        setPending(false);
      }
    },
  };
}

/** The status line, the person's own release button and the last deploy's result. */
function Decision({ statusKey, reason, blocked, busy, deploy, onApprove }: DecisionProps) {
  const t = useT();
  return (
    <section style={{ display: 'grid', gap: 'var(--space-3)' }}>
      <strong id="release-reason" role="status" aria-live="polite" data-reason={reason ?? 'ready'}>
        {t(statusKey)}
      </strong>
      <Row>
        <Button
          size="lg"
          style={actionStyle}
          aria-describedby="release-reason"
          loading={busy}
          disabled={blocked}
          onClick={onApprove}
        >
          {t('studio.later.rel.approve')}
        </Button>
      </Row>
      {deploy && (
        <>
          <Row>
            <RunBadge run={deploy} />
          </Row>
          <RunResult run={deploy} />
        </>
      )}
    </section>
  );
}

export function ServedRelease({
  release,
  server = { destination: '', addressKind: 'domain', address: '' },
  onServer,
  onRun,
  onReleases,
  needsRight,
  icon,
}: ServedReleaseProps) {
  const t = useT();
  const d = useDecision(server);
  const rows = releasePrerequisites(release, server, !needsRight && Boolean(onRun), d.reviewed);
  const reason = rows.find((p) => !settled(p.reason))?.reason;
  const busy = d.pending || release.runs.deploy?.state === 'running';
  const blocked = Boolean(reason) || busy || d.decided;
  const status = d.decided
    ? 'studio.release.decided'
    : reason
      ? `studio.release.reason.${reason}`
      : 'studio.release.ready';
  return (
    <Page
      title={t('studio.frame.page.release')}
      sub={t('studio.release.intro')}
      actions={
        <Button disabled={!onReleases} variant="secondary" onClick={onReleases} style={actionStyle}>
          {t('studio.frame.place.release')}
        </Button>
      }
    >
      <Place id="tabs:release" />
      <WithHostSide id="side:release">
        <Stack>
          <DestinationPanel server={server} onServer={onServer} busy={busy} onReview={d.review} />
          {icon}
          <ReleasePrerequisites rows={rows} main={release.main} />
          <Decision
            statusKey={status}
            reason={reason}
            blocked={blocked}
            busy={busy}
            deploy={release.runs.deploy}
            onApprove={() => {
              if (!blocked) void d.decide(() => onRun?.('deploy', { ...server }));
            }}
          />
          <Place
            id="approve:release"
            subject={release.main ? { release: release.main } : undefined}
          />
        </Stack>
      </WithHostSide>
    </Page>
  );
}
