import type {
  ModelUsage,
  SDKAssistantMessage,
  SDKMessage,
  SDKResultMessage,
  SDKSystemMessage,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import type { z } from 'zod';
import type { Status } from '../call.ts';
import type { CallStep } from '../entities.ts';
import type { Attempt } from '../loop.ts';

/**
 * How the Claude Agent SDK's messages become the attempt's steps, tool calls, tokens, cost and
 * answer, and the rules they are checked against as they arrive.
 */

/** The in-process MCP server that carries the product's tools: the CLI names them `mcp__tools__<name>`. */
export const SERVER = 'tools';
export const PREFIX = `mcp__${SERVER}__`;
/** The SDK's own tool for the typed answer (`outputFormat`), offered only when the purpose has one. */
export const STRUCTURED_OUTPUT = 'StructuredOutput';

type ToolCallLog = CallStep['toolCalls'][number];
type Tokens = Attempt['usage'];

export interface Reading {
  attempt: Attempt;
  /** The only tools the CLI may offer or call: the product's, and the typed answer's. */
  allowed: ReadonlySet<string>;
  schema: z.ZodType | undefined;
  maxSteps: number;
  onText?: ((text: string) => void) | undefined;
  /** Tool calls by the model's tool-use ID, to join their results. */
  calls: Map<string, ToolCallLog>;
  /** Each model response's tokens by message ID; the result's totals replace their sum. */
  tokens: Map<string, Tokens>;
  /** The result came: the run ended on its own. */
  ended: boolean;
}

export const reading = (
  attempt: Attempt,
  allowed: ReadonlySet<string>,
  schema: z.ZodType | undefined,
  maxSteps: number,
  onText?: (text: string) => void,
): Reading => ({
  attempt,
  allowed,
  schema,
  maxSteps,
  onText,
  calls: new Map(),
  tokens: new Map(),
  ended: false,
});

/** Adds one message to the attempt. Returns why the run must stop when the message breaks a rule. */
export function readMessage(r: Reading, m: SDKMessage): string | undefined {
  if (m.type === 'system' && m.subtype === 'init') return checkInit(r, m);
  // Messages with a parent come from subagents, which the runtime doesn't offer.
  if (m.type === 'assistant' && m.parent_tool_use_id === null) return readStep(r, m);
  if (m.type === 'user' && m.parent_tool_use_id === null) readToolResults(r, m);
  else if (m.type === 'result') readResult(r, m);
  return undefined;
}

/** The session the CLI started: signed in with the product's key, offering only the product's tools. */
function checkInit(r: Reading, m: SDKSystemMessage): string | undefined {
  if (m.apiKeySource !== 'ANTHROPIC_API_KEY') {
    return `the Claude Agent SDK signed in with "${m.apiKeySource}", not the product's ANTHROPIC_API_KEY`;
  }
  const others = m.tools.filter((name) => !r.allowed.has(name));
  if (others.length > 0) {
    return `the Claude Agent SDK offered tools that aren't the product's: ${others.join(', ')}`;
  }
  return undefined;
}

const write = (r: Reading, step: CallStep, text: string) => {
  step.text += text;
  r.attempt.text += text;
  r.attempt.produced = true;
  r.onText?.(text);
};

const sum = (all: Iterable<Tokens>): Tokens => {
  const total = { inputTokens: 0, outputTokens: 0 };
  for (const t of all) {
    total.inputTokens += t.inputTokens;
    total.outputTokens += t.outputTokens;
  }
  return total;
};

/**
 * One model response, which may arrive in several messages sharing its ID: one step with its
 * text and tool calls. The typed answer is written as the step's text, as on `direct`.
 */
function readStep(r: Reading, m: SDKAssistantMessage): string | undefined {
  const { attempt } = r;
  const { id, model, content, usage } = m.message;
  const isNew = !r.tokens.has(id);
  let step = attempt.steps.at(-1);
  if (!step || isNew) {
    step = { text: '', toolCalls: [] };
    attempt.steps.push(step);
  }
  // An error message is the CLI's own (its model "<synthetic>"), not a model's.
  if (!m.error) attempt.servedModel = model;
  const cached = (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
  r.tokens.set(id, { inputTokens: usage.input_tokens + cached, outputTokens: usage.output_tokens });
  attempt.usage = sum(r.tokens.values());
  for (const block of content) {
    if (block.type === 'text') write(r, step, block.text);
    else if (block.type === 'tool_use') {
      if (!r.allowed.has(block.name))
        return `it called a tool that isn't the product's: ${block.name}`;
      if (block.name === STRUCTURED_OUTPUT) write(r, step, JSON.stringify(block.input));
      else {
        const call: ToolCallLog = { tool: block.name.slice(PREFIX.length), input: block.input };
        step.toolCalls.push(call);
        r.calls.set(block.id, call);
        attempt.produced = true;
      }
    } else if (block.type === 'server_tool_use' || block.type === 'mcp_tool_use') {
      return `it called a tool that isn't the product's: ${block.name}`;
    }
  }
  return undefined;
}

const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content
          .map((b: { type?: string; text?: string }) => (b.type === 'text' ? b.text : ''))
          .join('')
      : '';

/** A tool's result is the JSON its handler wrote; anything else stays text. */
const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

/** The results of the step's tool calls, which the CLI sends back to the model. */
function readToolResults(r: Reading, m: SDKUserMessage): void {
  const { content } = m.message;
  if (typeof content === 'string') return;
  for (const block of content) {
    if (block.type !== 'tool_result') continue;
    const call = r.calls.get(block.tool_use_id);
    if (!call) continue;
    const text = textOf(block.content);
    if (block.is_error) call.error = text;
    else call.output = parsed(text);
  }
}

/** Why a run that ended early ended, in the log's words. */
const reasonOf = (m: SDKResultMessage, maxSteps: number): string => {
  if (m.subtype === 'error_max_turns') return `it used all ${maxSteps} steps without answering`;
  if (m.subtype === 'error_max_structured_output_retries')
    return 'output does not match the schema';
  return m.subtype === 'success' ? m.result : m.errors.join('; ') || m.subtype;
};

/**
 * The end of the run: the answer, typed when the purpose has an output schema, and the SDK's
 * totals of tokens and cost over every model call. Its cost is reported unless the SDK had to
 * guess a model's price, when the product's prices count instead.
 */
function readResult(r: Reading, m: SDKResultMessage): void {
  const { attempt } = r;
  r.ended = true;
  const models: ModelUsage[] = Object.values(m.modelUsage);
  if (models.length > 0) {
    attempt.usage = sum(
      models.map((u) => ({
        inputTokens: u.inputTokens + u.cacheReadInputTokens + u.cacheCreationInputTokens,
        outputTokens: u.outputTokens,
      })),
    );
    if (models.every((u) => u.costBasis !== 'unknown')) {
      attempt.reportedCostMicroUsd = Math.round(m.total_cost_usd * 1_000_000);
    }
  }
  const fail = (status: Status, error: string) => Object.assign(attempt, { status, error });
  if (m.subtype !== 'success' || m.is_error) {
    const typed = m.subtype === 'error_max_structured_output_retries';
    fail(typed ? 'check_failed' : 'error', reasonOf(m, r.maxSteps));
    return;
  }
  if (!r.schema) {
    attempt.output = m.result;
    return;
  }
  const typed = r.schema.safeParse(m.structured_output);
  if (typed.success) attempt.output = typed.data;
  else fail('check_failed', 'output does not match the schema');
}
