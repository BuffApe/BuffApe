// Sample settings to draw a block with in the studio: a block's own example when its piece is one
// BuffCore knows, else settings made from its schema (each text "Sample text", each list two
// items). Samples are data, never translated, and always checked against the block's settings, so
// a sample that no longer fits draws nothing rather than a wrong block.
import type { BlockDefinition } from '@buffcore/contracts/content';
import { z } from 'zod';

const TEXT = 'Keys made in a sandbox never work in production.';

/** Examples for the blocks of BuffCore's own pieces, by type. */
export const KNOWN_SAMPLES: Readonly<Record<string, Record<string, unknown>>> = {
  paragraph: {
    text: 'Every Monday starts with one question: what would make this week a good one?',
  },
  heading: { level: 2, text: 'Plan your week in minutes' },
  'docs.callout': { tone: 'info', text: TEXT },
  'docs.steps': {
    steps: [
      { title: 'Install the tool' },
      { title: 'Sign in once' },
      { title: 'Run your first check' },
    ],
  },
  'docs.tabs': {
    tabs: [
      { label: 'macOS', text: 'Open the installer and follow its steps.' },
      { label: 'Windows', text: 'Run the installer.' },
      { label: 'Linux', text: 'Use your package manager.' },
    ],
  },
  'docs.cards': {
    cards: [
      { title: 'Quick start', text: 'Ten minutes, start to end.' },
      { title: 'Reference', text: 'Every option.' },
    ],
  },
  'docs.accordion': {
    items: [
      { title: 'Can I change plans later?', text: 'Yes, at any time.' },
      { title: 'Where is my data kept?', text: 'In your own database.' },
    ],
  },
  'docs.code_group': {
    files: [{ label: 'install.sh', language: 'sh', code: 'npm install --save tool' }],
  },
};

type Schema = {
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  minimum?: number;
  minLength?: number;
  minItems?: number;
  items?: Schema;
  properties?: Record<string, Schema>;
  anyOf?: Schema[];
  oneOf?: Schema[];
};

/** A value for one JSON Schema node: plain sample words, the first choice, a list of two. */
export function sampleValue(s: Schema): unknown {
  if (s.const !== undefined) return s.const;
  if (s.enum?.length) return s.enum[0];
  if (s.default !== undefined) return s.default;
  const choice = s.anyOf ?? s.oneOf;
  if (choice?.length)
    return sampleValue(choice.find((c) => c.type !== 'null') ?? (choice[0] as Schema));
  const type = Array.isArray(s.type) ? s.type.find((t) => t !== 'null') : s.type;
  switch (type) {
    case 'string':
      return 'Sample text'.padEnd(s.minLength ?? 0, '.');
    case 'integer':
    case 'number':
      return s.minimum ?? 1;
    case 'boolean':
      return false;
    case 'array':
      return Array.from({ length: Math.max(s.minItems ?? 0, 2) }, () => sampleValue(s.items ?? {}));
    case 'object':
      return Object.fromEntries(
        Object.entries(s.properties ?? {}).map(([key, child]) => [key, sampleValue(child)]),
      );
    default:
      return null;
  }
}

/** Settings made from a block's schema, or undefined when its schema can't be read. */
function fromSchema(def: BlockDefinition): Record<string, unknown> | undefined {
  try {
    const schema = z.toJSONSchema(def.settings, { io: 'input', unrepresentable: 'any' });
    const value = sampleValue(schema as Schema);
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** The settings the studio draws a block with, checked against it; undefined when none fit. */
export function sampleOf(def: BlockDefinition): Record<string, unknown> | undefined {
  for (const candidate of [KNOWN_SAMPLES[def.type], fromSchema(def)]) {
    if (!candidate) continue;
    const parsed = def.settings.safeParse(candidate);
    if (parsed.success) return candidate;
  }
  return undefined;
}
