// Making an agent ready on this computer: a short sheet with the steps the person takes outside the
// studio (install or update, sign in), read from the agent table, then one check. The studio installs
// nothing, downloads nothing and signs in to nothing.
import { type AgentId, agentRow } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { CopyButton } from '../../../components/CopyButton.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import { AgentFacts } from './AgentAdd.tsx';
import { type AgentSetup, agentSetup } from './agent-setup.ts';
import type { AgentRow } from './types.ts';

export type AvailabilityCheck = 'idle' | 'pending' | 'failed' | 'notYet';
export type SetupNeed = 'missing' | 'signin' | 'old';

const steps = {
  margin: 0,
  paddingInlineStart: 'var(--space-5)',
  display: 'grid',
  gap: 'var(--space-4)',
} as const;
// The grid sits inside the item: a grid `li` loses its number.
const step = { display: 'grid', gap: 'var(--space-2)' } as const;

/** A command to run, shown as code with a copy button; never run by the studio. */
function Command({ text }: { text: string }) {
  const t = useT();
  return (
    <span
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        padding: 'var(--space-2) var(--space-3)',
        background: 'var(--surface-sunken)',
        border: 'var(--border-width-hairline) solid var(--border-hairline)',
        borderRadius: 'var(--radius-control)',
      }}
    >
      <code
        translate="no"
        style={{ ...monoText, flex: '1 1 0', minWidth: 0, overflowWrap: 'anywhere' }}
      >
        {text}
      </code>
      <CopyButton
        text={text}
        label={t('studio.loop.agents.sheet.copy')}
        copiedLabel={t('studio.loop.agents.sheet.copied')}
      />
    </span>
  );
}

/** Install it, or update it when it is too old. */
function InstallStep({ setup, need }: { setup: AgentSetup; need: SetupNeed }) {
  const t = useT();
  const old = need === 'old';
  if (!setup.install)
    return <li>{t(`studio.loop.agents.sheet.${old ? 'updateDocs' : 'installDocs'}`)}</li>;
  return (
    <li>
      <div style={step}>
        <span>
          {old
            ? setup.minimum
              ? t('studio.loop.agents.sheet.updateTo', { minimum: setup.minimum })
              : t('studio.loop.agents.sheet.updateRun')
            : t('studio.loop.agents.sheet.run')}
        </span>
        <Command text={setup.install} />
      </div>
    </li>
  );
}

function SignInStep({ setup, first }: { setup: AgentSetup; first: boolean }) {
  const t = useT();
  if (!setup.signIn) return <li>{t('studio.loop.agents.sheet.signinDocs')}</li>;
  return (
    <li>
      <div style={step}>
        <span>{t(`studio.loop.agents.sheet.${first ? 'run' : 'signinRun'}`)}</span>
        <Command text={setup.signIn.run} />
        {setup.signIn.type && (
          <>
            <span>{t('studio.loop.agents.sheet.thenType')}</span>
            <Command text={setup.signIn.type} />
          </>
        )}
      </div>
    </li>
  );
}

/** The steps for this agent, in the order a person does them. */
function Steps({ setup, need }: { setup: AgentSetup; need: SetupNeed }) {
  const t = useT();
  return (
    <ol style={steps}>
      {need !== 'signin' && <InstallStep setup={setup} need={need} />}
      {need !== 'old' && <SignInStep setup={setup} first={need === 'signin'} />}
      <li>{t('studio.loop.agents.sheet.back')}</li>
    </ol>
  );
}

function Docs({ agent, setup }: { agent: AgentRow; setup: AgentSetup }) {
  const t = useT();
  return (
    <a href={setup.docs} target="_blank" rel="noreferrer" style={{ justifySelf: 'start' }}>
      {t('studio.loop.agents.sheet.docs', { name: agent.name })}
    </a>
  );
}

const TITLE = { missing: 'install', signin: 'signin', old: 'update' } as const;

export function AgentSetupSheet({
  agent,
  need,
  check,
  onCheck,
  onClose,
}: {
  agent: AgentRow;
  need: SetupNeed;
  check: AvailabilityCheck;
  onCheck?: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const pending = check === 'pending';
  const setup = agent.setup ?? agentSetup(agentRow(agent.id as AgentId));
  const away = setup.unavailable;
  return (
    <Sheet
      title={t(`studio.loop.agents.sheet.${TITLE[need]}`, { name: agent.name })}
      onClose={onClose}
      footer={
        away ? undefined : (
          <Button
            size="lg"
            loading={pending}
            disabled={!onCheck || pending}
            onClick={onCheck}
            fullWidth
          >
            {t('studio.loop.agents.sheet.check')}
          </Button>
        )
      }
    >
      <div style={{ ...bodyText, display: 'grid', gap: 'var(--space-4)' }}>
        {/* Its label and how it asks, as its option in "Add an agent" said. */}
        {(agent.label || agent.asks) && (
          <span
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 'var(--space-1) var(--space-2)',
            }}
          >
            <AgentFacts a={agent} />
          </span>
        )}
        {away ? (
          <>
            <p style={{ margin: 0, color: 'var(--text-strong)' }}>
              {t('studio.loop.agents.sheet.notOn', {
                name: agent.name,
                os: t(`studio.loop.agents.os.${away}`),
              })}
            </p>
            {away === 'win32' && <p style={{ margin: 0 }}>{t('studio.loop.agents.sheet.wsl')}</p>}
          </>
        ) : (
          <Steps setup={setup} need={need} />
        )}
        <Docs agent={agent} setup={setup} />
        <p style={{ ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 }}>
          {t('studio.loop.agents.sheet.never')}
        </p>
        <p role="status" aria-live="polite" style={{ margin: 0, color: 'var(--text-strong)' }}>
          {check === 'pending'
            ? t('studio.loop.availability.pending')
            : check === 'failed'
              ? t('studio.loop.availability.failed')
              : check === 'notYet'
                ? t('studio.loop.agents.sheet.notYet', { name: agent.name })
                : null}
        </p>
      </div>
    </Sheet>
  );
}
