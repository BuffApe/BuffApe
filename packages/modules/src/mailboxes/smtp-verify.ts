import type { Readable } from 'node:stream';
import type { SendMailOptions, SMTPTransportOptions } from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';
import SMTPConnection from 'nodemailer/lib/smtp-connection';
import { MailboxRefused } from './refusal.ts';

const QUIT_GRACE_MS = 100;
const SMTP_TIMEOUT_MS = 20_000;
const AUTH_COMPLETE = /^(?:235-[^\r\n]*\r?\n)*235(?: [^\r\n]*)?$/;

export const verifySmtp = (options: SMTPTransportOptions) =>
  withAuthenticatedSmtp(options, async () => {});

export async function sendSmtp(options: SMTPTransportOptions, message: SendMailOptions) {
  let body: Readable | undefined;
  try {
    return await withAuthenticatedSmtp(options, (connection) => {
      const mime = new MailComposer({
        ...message,
        disableFileAccess: true,
        disableUrlAccess: true,
      }).compile();
      const stream = mime.createReadStream();
      body = stream;
      return new Promise<{ messageId: string }>((resolve, reject) => {
        connection.send(mime.getEnvelope(), stream, (error) =>
          error ? reject(error) : resolve({ messageId: mime.messageId() }),
        );
      });
    });
  } finally {
    body?.destroy();
  }
}

/** A single deadline covers connect, verified AUTH and (for send) the final DATA reply. */
async function withAuthenticatedSmtp<T>(
  options: SMTPTransportOptions,
  work: (connection: SMTPConnection) => Promise<T>,
): Promise<T> {
  const connection = new SMTPConnection(options);
  const deadline = Date.now() + SMTP_TIMEOUT_MS;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let finished = false;
  let completed = false;
  try {
    const result = await new Promise<T>((resolve, reject) => {
      const fail = (error: unknown) => {
        finished = true;
        reject(error);
      };
      const unavailable = () => fail(new MailboxRefused('unavailable'));
      timeout = setTimeout(() => fail(new MailboxRefused('timeout')), SMTP_TIMEOUT_MS);
      connection.on('error', fail);
      connection.once('end', unavailable);
      connection.connect((error) => {
        if (finished) return;
        if (error) return fail(error);
        if (!connection.allowsAuth || !options.auth) return unavailable();
        connection.login(options.auth, (error) => {
          if (finished) return;
          if (error) return fail(error);
          const reply = connection.lastServerResponse;
          if (!connection.authenticated || !reply || !AUTH_COMPLETE.test(reply))
            return unavailable();
          void Promise.resolve()
            .then(() => {
              if (!finished) return work(connection).then(resolve, fail);
            })
            .catch(fail);
        });
      });
    });
    completed = true;
    return result;
  } finally {
    finished = true;
    clearTimeout(timeout);
    const grace = Math.max(0, Math.min(QUIT_GRACE_MS, deadline - Date.now()));
    await closeSmtp(connection, completed, grace);
  }
}

/** Wait for the real socket, including the TLS socket after a STARTTLS upgrade. */
function closeSmtp(connection: SMTPConnection, quit: boolean, grace: number): Promise<void> {
  const socket = connection._socket;
  if (!socket || socket.closed) {
    connection.close();
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      connection.close();
      socket.destroy();
    }, grace);
    socket.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
    if (quit) connection.quit();
    else connection.close();
  });
}
