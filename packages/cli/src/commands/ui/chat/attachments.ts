import { readFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { StringDecoder } from 'node:string_decoder';
import { type Attachment, sendBody } from '@buffcore/contracts/workbench';
import type { UiRequest } from '../routes.ts';
import { AGENT_DEFS, type ChatImage } from './defs.ts';
import { t } from './prompt.ts';

// Nine 20,000-character strings (text + eight transcripts), each JSON-escaped to six bytes.
const TRANSCRIPT_LIMIT = 1_100_000;
const IMAGE_LIMIT = TRANSCRIPT_LIMIT + 8 * 5 * 1024 * 1024;

async function readSendText(req: IncomingMessage): Promise<string> {
  const decoder = new StringDecoder('utf8');
  let text = '';
  let size = 0;
  let image = false;
  let tail = '';
  // Keep the request intact on refusal so the route can still answer 400.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += Buffer.byteLength(chunk);
    const part = decoder.write(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    image ||= (tail + part).includes('"image/');
    tail = (tail + part).slice(-7);
    if (size > (image ? IMAGE_LIMIT : TRANSCRIPT_LIMIT)) throw new Error('body limit');
    text += part;
  }
  return text + decoder.end();
}

/** Only image sends get the larger budget; all validation precedes chat writes. */
export async function readSendBody({ req, body: read }: UiRequest) {
  const text = req[Symbol.asyncIterator]
    ? await readSendText(req)
    : JSON.stringify(await read(IMAGE_LIMIT));
  const body = sendBody.parse(JSON.parse(text));
  if (
    Buffer.byteLength(text) > TRANSCRIPT_LIMIT &&
    !body.attachments?.some((a) => a.kind === 'image')
  )
    throw new Error('body limit');
  return body;
}

export function withTranscripts(text: string, attachments: readonly Attachment[]): string {
  const transcripts = attachments.filter((item) => item.kind === 'transcript');
  // Files brought into plan/sources/ by the sources route: the turn names them to the agent.
  // One line each: a path holding a line break or another control character is left out.
  const sources = attachments
    .flatMap((item) => (item.kind === 'sources' ? item.paths : []))
    .filter((path) => ![...path].some((char) => char.charCodeAt(0) < 32));
  return [
    text,
    ...transcripts.map(({ text }) => `${t('chat.transcript')}\n${text.replace(/^/gm, '> ')}`),
    ...(sources.length
      ? [`${t('chat.sources')}\n${sources.map((path) => `- plan/sources/${path}`).join('\n')}`]
      : []),
  ].join('\n\n');
}

/**
 * Claude reads one stream-json user message on stdin (its plain stdin gives up after 3 s, and the
 * text is written only once the turn is recorded), with image blocks; the other CLIs take the
 * prompt as text and stored image paths in argv.
 */
export function stdinInput(id: string, prompt: string, images: readonly ChatImage[]): string {
  const turn = AGENT_DEFS.find((def) => def.id === id)?.turn;
  if (!turn?.stdin.includes('stream-json')) return prompt;
  if (turn.images !== 'stream-json') images = [];
  return `${JSON.stringify({
    type: 'user',
    message: {
      role: 'user',
      content: [
        { type: 'text', text: prompt },
        ...images.map(({ path, type }) => ({
          type: 'image',
          source: { type: 'base64', media_type: type, data: readFileSync(path).toString('base64') },
        })),
      ],
    },
  })}\n`;
}
