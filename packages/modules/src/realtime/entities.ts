import { SESSION_SENDERS } from '@buffcore/contracts/realtime';
import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';

/**
 * A live session: who started it, for which profile, whether it is a preview, and how it ended.
 * A product keeps its own fields in its own table keyed by the session's ID (e.g. a tutoring app: the
 * lesson version and talk mode).
 */
export const RtSession = defineEntity({
  name: 'RtSession',
  tableName: 'rt_sessions',
  properties: {
    id: primaryId(),
    userId: p.uuid(),
    profileId: p.uuid().nullable(),
    preview: p.boolean().default(false),
    startedAt: p.datetime().onCreate(() => new Date()),
    endedAt: p.datetime().nullable(),
    /**
     * The product's word for how it ended (e.g. a tutoring app: completed, stopped), or BuffCore's
     * `consent_withdrawn` (`withdrawn.ts`).
     */
    outcome: p.text().nullable(),
  },
});

/**
 * Every message on a session's socket but `hello`, in order: `seq` is its place in the log (a server
 * message carries it as its own `seq`), `id` the message's own ID (duplicates are ignored by it),
 * `at` when the server logged it, and `payload` the message as it travelled. Text only: audio
 * never travels on the socket.
 */
export const SessionLog = defineEntity({
  name: 'SessionLog',
  tableName: 'session_log',
  uniques: [{ properties: ['sessionId', 'seq'] }],
  properties: {
    id: primaryId(),
    sessionId: p.uuid(),
    seq: p.integer(),
    sender: p.enum(SESSION_SENDERS),
    at: p.datetime(),
    payload: p.json<Record<string, unknown>>(),
  },
});
markSensitive('SessionLog', { payload: 'content' });
