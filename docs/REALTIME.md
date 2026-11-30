# Real-time

The `realtime` feature (v0.3), for products with live sessions: an authenticated WebSocket per live session, typed messages with sequence numbers, a session log, and resend on reconnect. Products own their session logic, and anything else that runs in a session, such as voice (e.g. a tutoring app's voice engine and speech service are a tutoring app's).

## Principles

1. **BuffCore moves messages; the product decides what they mean.**
2. **The page always works.** If the network fails, the user keeps working, and the session continues.
3. **Text and UI actions only.** No audio or files travel on the session socket.

## Real-time sessions

The `realtime` feature (v0.3): `@buffcore/modules/realtime` on the server, its contracts in `@buffcore/contracts/realtime`. A product declares its message types and handlers; BuffCore moves, logs and resends the messages.

```ts
// Shared by app and API (e.g. a tutoring app: packages/shared)
export const answerSubmit = wsMessage('answer.submit', { itemId: z.string(), value: z.string() });
export const verdict = wsMessage('verdict', { itemId: z.string(), result: z.enum(['correct', 'not_yet']) });

// API, where the app is composed: buffcoreModules(product, { realtime })
export const realtime = defineRealtime({
  path: '/v1/tutor/ws',
  messages: [answerSubmit], // what a client may send
  ticketSeconds: 60,
  onOpen: async (ctx, session) => rebuild(await readLog(ctx, session.id)),
  onMessage: async (ctx, session, message) =>
    session.send(verdict, { itemId: message.itemId, result: grade(message) }),
});

// API, the product's start route: answers { sessionId, wsTicket }
handle(startTutor, ({ body }, ctx) => startSession(ctx, { profileId: body.profileId }));

// App, inside <AppShell>: one session while the screen is mounted
const { api } = useShell();
const live = useLiveSession({
  start: () => api.call(startTutor, { body: { profileId } }),
  path: '/v1/tutor/ws',
  receives: [verdict], // what the server may send
  onMessage: (message) => dispatch(message), // each one once, in order
});
live.send(answerSubmit, { itemId, value }); // waits while the socket is down
```

- **Connecting.** `startSession(ctx, { profileId?, preview? })` records a session for the signed-in person and answers `LiveSessionStart` `{ sessionId, wsTicket }` (e.g. a tutoring app: `POST /v1/tutor/sessions`). Who may start one for which profile is the product's rule, but a device in profile mode (on a start route whose `actors` name its kinds) starts sessions only for the profile it acts as, and none before one is picked (403). None starts for a paused profile (`profile_paused`, [IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#devices-in-profile-mode)), nor for one that lacks a required consent, whoever asks: a member, an operator or the profile itself (`consent_required`, 403, with `profileId` and `kinds`, read in the profile's own account; [PRIVACY_SECURITY.md](PRIVACY_SECURITY.md#consent)), and a withdrawal that leaves the profile without one ends its open sessions at once (outcome `consent_withdrawn`, the socket closed with 4410 wherever it is). While the apps are in maintenance mode no ticket is given and no new socket opens (503 `maintenance`, [ADMIN_SHELL.md](ADMIN_SHELL.md#operations-v01-v03-v06)). A ticket works once, for the product's `ticketSeconds` (e.g. a tutoring app: 60 s), and Redis keeps only its hash. The client opens `wss://…<path>?ticket=…` (`@fastify/websocket` on the server), and the socket acts as the person who got the ticket. Every reconnect needs a fresh ticket: `POST /v1/realtime/sessions/:sessionId/ticket` gives one to the person (or profile) who started the session, until it ends.
- **Messages.** Every message carries the envelope `{ t, id, seq, sid, at }`: the type, a UUIDv7, the sender's sequence number, the session ID and a timestamp. Each type is a Zod schema declared with `wsMessage()` from `@buffcore/contracts`, shared by app and API, and both ends read every frame with `readWsMessage`. A type with variants is `{ t, schema: z.discriminatedUnion(key, [wsMessage(t, …).schema, …]) }`, and `send` takes each variant's own fields (`WsFields`). Text and UI actions only, at most 64 KB a frame. `hello`, `welcome` and `beat` are BuffCore's; a product can't declare them.
- **Sequence numbers.** A client numbers its messages from 1. A server message's `seq` is its place in the session log, so the server's numbers keep increasing, with gaps where client messages sit.
- **Reconnect.** The client's first message on every socket is `hello{lastServerSeq}` (0 on a first connect). The server resends its messages after that `seq` from the log, then answers `welcome{lastClientSeq}`, the last client `seq` it logged: the client drops what its outbox holds up to it and sends the rest, in order. Duplicates are ignored by `id`, so sending again is always safe. While the socket is down the page stays usable and user actions queue. The product shows a notice (e.g. a tutoring app: "Reconnecting… keep working.").
- **Handlers.** `onMessage` gets each new client message once, after it is logged (without it, messages are only logged). Calls run one at a time per session, in order, so a long job (e.g. a streamed AI turn) starts without being awaited and sends as it goes. `session.send(type, fields)` logs a message and sends it if the socket is open; otherwise the client gets it on reconnect. `session.end(outcome)` records how it ended and closes the socket. A handler that throws is reported to the errors module, and the socket stays open.
- **Close codes** (`CLOSE_CODES`): 4400 a frame was refused (binary, not JSON, an unknown type, invalid, another session's, or not `hello` first; 1009 for a frame over 64 KB), 4401 the ticket was missing, used or expired, 4409 another socket replaced this one, 4410 the session ended. The client reconnects after 4401 and after any close not listed (a dropped network, a restarting server, a server error), never after the others.
- **Keep-alive.** A network that vanishes closes nothing, so both ends watch. Every 10 s (`beatSeconds`, which tests shorten) the server sends `BEAT` (`{"t":"beat"}`, from `@buffcore/contracts/realtime`) and a protocol ping on every socket. A beat isn't logged, has no `seq` and reaches no product. A socket that answers no ping for three beats (30 s) is terminated; its session stays open for the client's reconnect.
- **The client.** `startLiveSession({ api, start, path, receives, onMessage, onState, outbox? })` from `@buffcore/sdk` (browser and React Native) does all of this. In the app, `useLiveSession({ start, path, receives, onMessage, outbox? })` from `@buffcore/app-shell` starts a session on mount and closes it on unmount; it reads its options on mount, so another session needs a remount (a new `key`). It gives:
  - **`state`:** `connecting` until the first `welcome`, `open`, `reconnecting` after a drop, and `closed` for good. When the server or a failure closed it, `reason` says why: the close code, or the error from the start route or a refused ticket.
  - **`send(type, fields)`:** checks the message with its type's schema (a bug throws where it is made), numbers it from 1 and keeps it until a `welcome` covers it. Sends made before the start answers, before `welcome` or while the socket is down wait and go out in order. After `closed` they are ignored.
  - **`onMessage`:** each server message once, by `seq`. A type the app doesn't know (an older app on a newer API) is skipped.
  - **Reconnects** wait 0.5 s, doubling to 10 s, each cut by up to half at random, and never give up while the screen is open. Each one renews the ticket first. After 4401 the ticket is renewed at once, but not twice in a row. A ticket request that fails is retried, unless the server refuses it (a 4xx other than 429): then the session closes.
  - **Resuming after a reload:** `start` may answer an existing session with a ticket from `renewTicket`. The server then resends all of the session's messages, and the new client numbers its own on after the session's last client message.
  - **The outbox across a reload** (v0.4): `outbox: { load(sessionId), save(sessionId, messages) }` (`LiveOutbox`) keeps the outbox in the product's storage (localStorage or AsyncStorage, not `expo-secure-store`, whose values Android caps near 2 KB), so a page that reloads during an outage loses nothing; without it nothing is stored. Each change is saved, one save at a time (either method may be async), so the copy holds what was sent since the last `welcome`: with no drop, everything. On a resume the saved messages are loaded and go out first, in order, after `welcome` drops what it covers, and the new client numbers its own on after them. `save(sessionId, [])` means none wait: once a `welcome` covers them all, or when the session ends or a frame is refused. `close()` and 4409 leave the copy for a later resume. A storage failure is logged once (its kind, never what was stored) and the session goes on; a copy that can't be read is left as it is, never written over, and that session stays in memory. On the web, one localStorage entry per session (in React Native, AsyncStorage's `getItem`, `setItem` and `removeItem` the same way, awaited):

    ```ts
    const outbox: LiveOutbox = {
      load: (sessionId) => JSON.parse(localStorage.getItem(`outbox:${sessionId}`) ?? 'null'),
      save: (sessionId, messages) =>
        messages.length
          ? localStorage.setItem(`outbox:${sessionId}`, JSON.stringify(messages))
          : localStorage.removeItem(`outbox:${sessionId}`),
    };
    ```
  - **A quiet socket is dead:** a socket that has sent nothing for 25 s (`silenceSeconds`; any frame counts, beats included) is closed and replaced like a dropped one, and so is a socket that never opens. On the web, `offline` drops the socket at once, and `online` makes a waiting reconnect go now, from the shortest wait. React Native reports neither yet (NetInfo would).
- **Session state belongs to the product.** It holds its own state and logic and rebuilds them from the log (`readLog` in `onOpen`), so a session resumes on any API instance (e.g. a tutoring app: the tutor's pure reducer in `packages/engine`, with states preparing → ready → active ⇄ paused → ended).
- **One socket per session, on any of several API instances** (W7). A new socket's `hello` replaces the old one, on its instance or another. Any instance may log a message for a session (e.g. a long reply still running where the socket was before a reconnect), and the socket's instance sends it, in the log's order. The instances tell each other through one Redis channel, `<prefix>rt:fanout`, naming only the session: `sent` (a message was logged; the instance with the socket sends what the log holds after the last it sent), `replaced` (a socket answered `hello`; an older one elsewhere closes with 4409) and `ended` (a socket elsewhere closes with 4410; a withdrawn consent tells every instance, its own too). An instance without the session's socket ignores them, and what was said never passes through Redis. Two instances that log at once each take the next free `seq` (the log's `(session_id, seq)` key decides), so nothing is lost or doubled. On one instance, a message costs one publish more, and nothing else.

### The session log

- Sessions are rows in `rt_sessions`; their messages are stored in order in `session_log` ([DATA_MODEL.md](DATA_MODEL.md)), as they travelled: every message on the socket but `hello`, text only. Products build their own records from the log (e.g. a tutoring app: turns, evidence, learner-model updates), and `welcome`s mark the reconnects.
- The log holds content, so it stays apart from analytics events, which never do ([EVENTS_ANALYTICS.md](EVENTS_ANALYTICS.md)). The product sets its retention; the deletion job arrives with `privacy` (v0.5).
- The admin follows a session by reading its log after a sequence number, `GET /v1/admin/realtime/sessions/:sessionId/log?after=` (Owner): the live trace asks about once a second, and replay reads from 0. Reading a real person's log is an audited sensitive read, recorded once an hour per operator and session; a preview's is not.

### Preview sessions

- Same protocol, started with `startSession(ctx, { profileId, preview: true })`. A preview may only name a test profile (the profiles feature says which), the same rule as the content preview. It is isolated from analytics and real people's records ([CONTENT_PIPELINE.md](CONTENT_PIPELINE.md#preview-drafts-in-the-real-app)).
- **From the admin's embedded app** (v0.3): the product's start route says `preview: true`, so a preview token may call it ([IDENTITY_ACCESS.md](IDENTITY_ACCESS.md#preview-actors)). For a preview token, `startSession` always starts a preview, and only for the test profile its token names (`preview_profile` otherwise, also when it names none); `renewTicket` gives it tickets only for such a session, never for its operator's other sessions (404).
- A live trace follows it in the admin console (e.g. a tutoring app: turns, model calls, evidence, the resolver's decision). Replay plays a stored session from its log in the same player.

## Fallbacks

| Failure | What happens |
|---|---|
| Network drop | The page stays usable, actions queue, a reconnecting notice shows; on reconnect the server resends what was missed |

Products add their own (e.g. a tutoring app: AI failures fall back to authored lines).

## What a product supplies

The start route, message types, session logic and states; session log retention (e.g. a tutoring app: transcripts 90 days); and the copy for its session states.
