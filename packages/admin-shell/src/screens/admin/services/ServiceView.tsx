// One service in Admin › Services: its status from the last test (with the provider's reason when
// it failed), its settings, and beside them what the test does and who changed it last. Turn on or
// off and Send a test sit at the start of the action bar; saving changes is the one primary
// action. Its note (SMTP: no delivery events) sits under its name. The container asks before
// turning on or off. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { ActionBar } from '../../../components/ActionBar.tsx';
import { Button } from '../../../components/Button.tsx';
import { KV } from '../../../components/KV.tsx';
import { Page } from '../../../components/Page.tsx';
import { bodyText } from '../../../components/styles.ts';
import { useFormat } from '../../../hooks.ts';
import { BackButton } from '../../content/labels.tsx';
import type { Names } from '../../inbox/labels.ts';
import { Section } from '../../people/Section.tsx';
import { ServiceFields, type ServiceFieldsProps } from './ServiceFields.tsx';
import { StatusBanner } from './StatusBanner.tsx';
import { LastTest, ServiceStatusBadge } from './status.tsx';
import { missingFields, type ServiceRow } from './types.ts';

export interface ServiceViewProps extends Omit<ServiceFieldsProps, 'fields'> {
  service: ServiceRow;
  /** Operators' names by user ID; someone with no name here is no longer an operator. */
  names: Names;
  /** A test is running. */
  testing?: boolean;
  saving?: boolean;
  onSave: () => void;
  onTest: () => void;
  /** The container asks first. */
  onOn: () => void;
  /** The container asks first. */
  onOff: () => void;
  onBack: () => void;
  /** A translation key: the service that must be on before this one turns on (Google: Apple). */
  needsFirst?: string;
  /**
   * A translation key: the service on in this channel, which sends through one at a time (email);
   * this one turns on once that one is off.
   */
  takenBy?: string;
  notice?: ReactNode;
  /** The question asked before a change. */
  overlay?: ReactNode;
}

/** What the test does, and the service's facts. */
function Facts({ service, names }: { service: ServiceRow; names: Names }) {
  const t = useT();
  const f = useFormat();
  // A person, never an ID: their name, or that they're no longer an operator.
  const id = service.changedBy;
  const by = id && (names[id] ?? t('admin.services.facts.gone'));
  return (
    <>
      <Section title={t('admin.services.testTitle')}>
        <span style={{ ...bodyText, color: 'var(--text-muted)' }}>
          {t(`admin.services.testAbout.${service.channel}`, { service: t(service.label) })}
        </span>
      </Section>
      <Section title={t('admin.services.factsTitle')}>
        <KV
          items={[
            [t('admin.services.facts.status'), <ServiceStatusBadge key="s" row={service} />],
            [t('admin.services.facts.test'), <LastTest key="t" row={service} />],
            [
              t('admin.services.facts.changed'),
              service.changedAt ? (
                <span key="c" style={{ display: 'flex', flexDirection: 'column' }}>
                  {by && <span>{by}</span>}
                  <span>{f.dateTime(service.changedAt)}</span>
                </span>
              ) : (
                t('admin.services.facts.neverChanged')
              ),
            ],
          ]}
        />
      </Section>
    </>
  );
}

/** Under its name: what its channel does, and its note (SMTP: no delivery events). */
function Sub({ service }: { service: ServiceRow }) {
  const t = useT();
  const sub = t(`admin.services.sub.${service.channel}`);
  if (!service.note) return sub;
  return (
    <>
      {sub}
      <span style={{ display: 'block' }}>{t(service.note)}</span>
    </>
  );
}

export function ServiceView(props: ServiceViewProps) {
  const { service, names, edits, testing = false, saving = false } = props;
  const t = useT();
  const f = useFormat();
  const dirty = Object.keys(edits).length > 0;
  const missing = missingFields(service);
  const ready = missing.length === 0;
  const { needsFirst, takenBy } = props;
  const blocked = !service.on && (needsFirst ?? takenBy);
  const status = dirty
    ? t('admin.services.unsaved')
    : !ready
      ? t('admin.services.missing', { fields: f.list(missing.map((m) => t(m.label))) })
      : blocked
        ? t(needsFirst ? 'admin.services.needsFirst' : 'admin.services.takenBy', {
            service: t(blocked),
          })
        : null;
  return (
    <Page
      audit={false}
      title={t(service.label)}
      sub={<Sub service={service} />}
      actions={<BackButton label={t('admin.services.back')} onBack={props.onBack} />}
      margin={<Facts service={service} names={names} />}
      actionBar={
        <ActionBar
          secondary={
            <>
              {service.on ? (
                <Button variant="danger" icon="power" onClick={props.onOff}>
                  {t('admin.services.turnOff')}
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  icon="power"
                  disabled={!ready || dirty || Boolean(needsFirst ?? takenBy)}
                  onClick={props.onOn}
                >
                  {t('admin.services.turnOn')}
                </Button>
              )}
              <Button
                variant="secondary"
                icon="list-checks"
                disabled={!ready || dirty}
                loading={testing}
                onClick={props.onTest}
              >
                {t('admin.services.test')}
              </Button>
            </>
          }
          status={status}
          primary={
            <Button icon="check" disabled={!dirty} loading={saving} onClick={props.onSave}>
              {t('admin.services.save')}
            </Button>
          }
        />
      }
    >
      {props.notice}
      <StatusBanner service={service} testing={testing} />
      <ServiceFields
        fields={service.fields}
        edits={edits}
        replacing={props.replacing}
        onField={props.onField}
        onReplace={props.onReplace}
        onKeep={props.onKeep}
      />
      {props.overlay}
    </Page>
  );
}
