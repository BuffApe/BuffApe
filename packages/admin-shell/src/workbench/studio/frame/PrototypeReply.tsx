import { useT } from '@buffcore/i18n/react';
import { captionText, monoText } from '../../../components/styles.ts';
import { AgentMarkdown } from './AgentMarkdown.tsx';

const metadata =
  /^\s*(?:[-*]\s+)?\*{0,2}(?:scenes?|escenas?|journeys?|recorridos?|components?|componentes?|ids?)\*{0,2}:\*{0,2}\s+\S/i;
const heading = /^\s*(?:#{1,6}\s+)?\*{0,2}(?:details|detalles)\*{0,2}:?\*{0,2}\s*$/i;

/** Keep prose and its Markdown intact, folding the trailing technical references with stored detail. */
export function PrototypeReply({ text, detail }: { text: string; detail?: string }) {
  const t = useT();
  const lines = text.trimEnd().split(/\r?\n/);
  let end = lines.length;
  const explicit = lines.findLastIndex(
    (line, index) => index < lines.length - 1 && heading.test(line),
  );
  if (explicit >= 0) end = explicit + 1;
  else while (end > 0 && (metadata.test(lines[end - 1] ?? '') || !lines[end - 1]?.trim())) end--;
  const references = lines.slice(end).join('\n').trim();
  if (references && heading.test(lines[end - 1] ?? '')) end--;
  const prose = lines.slice(0, end).join('\n').trimEnd();
  const details = [references, detail?.trim()].filter(Boolean).join('\n');
  return (
    <>
      {prose && <AgentMarkdown text={prose} />}
      {details && (
        <details>
          <summary
            style={{
              ...captionText,
              cursor: 'pointer',
              alignContent: 'center',
              minBlockSize: 'var(--control-md)',
            }}
          >
            {t('simple.details')}
          </summary>
          <pre
            translate="no"
            style={{ ...monoText, margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
          >
            {details}
          </pre>
        </details>
      )}
    </>
  );
}
