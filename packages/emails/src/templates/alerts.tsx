// The API runs through tsx, which applies a tsconfig only to the product's own files, so
// this file names its JSX runtime itself.
/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Operator alerts (BR4): the urgent notice, its recovery notice and the daily digest. An incident
// names only what went wrong (a Status line or a module's alert), when, and where to look.
import { formatDate, formatDateTime, type T } from '@buffcore/i18n';
import { Text } from '@react-email/components';
import { defineEmail, textStyle } from '../email.tsx';

/** What went wrong: a Status line ("Payments: Webhooks") or a module's alert, and since when. */
export interface IncidentWords {
  /** A catalog key BuffCore's own lines use (`emails.alerts.line.<id>`), or a module's words. */
  name: string;
  state: 'down' | 'degraded' | 'unknown';
  startedAt: string;
  /** When it cleared; null while it hasn't. */
  recoveredAt: string | null;
  /** The screen that explains it: the line's, else Operations › Status. A full URL. */
  link: string;
}

const LINE = 'emails.alerts.line.';

/** A line's name in the reader's language: BuffCore's from the catalog (its ID when none), a module's as it gave it. */
export function lineName(t: T, name: string): string {
  const said = t(name);
  return said === name && name.startsWith(LINE) ? name.slice(LINE.length) : said;
}

/** The words an incident's messages fill in, its times in the reader's time zone. */
export function incidentValues(t: T, locale: string, incident: IncidentWords, timeZone: string) {
  const at = (iso: string | null) => (iso ? formatDateTime(locale, iso, timeZone) : '');
  return {
    name: lineName(t, incident.name),
    state: incident.state,
    from: at(incident.startedAt),
    to: at(incident.recoveredAt),
  };
}

/** Urgent while `recoveredAt` is null, else the recovery notice. */
const kindOf = (incident: IncidentWords) => (incident.recoveredAt ? 'recovered' : 'urgent');

export interface IncidentNotice {
  incident: IncidentWords;
  /** The operator's, for the times. */
  timeZone: string;
  /** The operator's language, for the push's times (the email has its own). */
  locale: string;
}

/** The push's title and body, with the link, in the reader's language. */
export function incidentPush(notice: IncidentNotice, t: T) {
  const words = incidentValues(t, notice.locale, notice.incident, notice.timeZone);
  const kind = kindOf(notice.incident);
  return {
    title: t(`emails.alerts.${kind}.pushTitle`, words),
    body: t(`emails.alerts.${kind}.pushBody`, words),
    link: notice.incident.link,
  };
}

/** The urgent notice, or its recovery notice once the incident has cleared. */
export const incidentNotice = defineEmail<IncidentNotice>({
  key: 'emails.incidentNotice',
  subject: ({ incident, timeZone }, { t, locale, productName }) =>
    t(`emails.alerts.${kindOf(incident)}.subject`, {
      ...incidentValues(t, locale, incident, timeZone),
      product: productName,
    }),
  Body: ({ incident, timeZone, ctx: { t, locale } }) => {
    const words = incidentValues(t, locale, incident, timeZone);
    const kind = kindOf(incident);
    return (
      <>
        <Text style={textStyle}>{t(`emails.alerts.${kind}.body`, words)}</Text>
        <Text style={textStyle}>{t('emails.alerts.open', { link: incident.link })}</Text>
        <Text style={textStyle}>{t(`emails.alerts.${kind}.next`)}</Text>
      </>
    );
  },
});

export interface IncidentDigest {
  /** The day it covers, `YYYY-MM-DD` in the operator's time zone. */
  day: string;
  incidents: readonly IncidentWords[];
  /** Operations › Status, a full URL. */
  link: string;
  timeZone: string;
}

/** The daily digest: the day's incidents, each with its link. A quiet day sends none. */
export const incidentDigest = defineEmail<IncidentDigest>({
  key: 'emails.incidentDigest',
  subject: ({ day, incidents }, { t, locale, productName }) =>
    t('emails.alerts.digest.subject', {
      product: productName,
      count: incidents.length,
      day: formatDate(locale, day, { dateStyle: 'full' }),
    }),
  Body: ({ day, incidents, link, timeZone, ctx: { t, locale } }) => (
    <>
      <Text style={textStyle}>
        {t('emails.alerts.digest.intro', { day: formatDate(locale, day, { dateStyle: 'full' }) })}
      </Text>
      {incidents.map((i) => (
        <Text key={`${i.name} ${i.startedAt}`} style={textStyle}>
          {t(
            i.recoveredAt ? 'emails.alerts.digest.item' : 'emails.alerts.digest.itemOpen',
            incidentValues(t, locale, i, timeZone),
          )}{' '}
          {i.link}
        </Text>
      ))}
      <Text style={textStyle}>{t('emails.alerts.digest.status', { link })}</Text>
    </>
  ),
});
