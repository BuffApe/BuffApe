import type { Ctx, PurposeDef } from '@buffcore/server';
import {
  jsonSchema,
  type ModelMessage,
  Output,
  stepCountIs,
  streamText,
  type ToolChoice,
  type ToolSet,
  tool,
} from 'ai';
import type { AiConfig, CandidateSpec } from './config.ts';
import { type Attempt, blank, failed, limitsOf, modelOf, record } from './loop.ts';

/**
 * One model step on a caller's own conversation, for the AI gateway over HTTP (`gateway/`): the
 * caller's messages and tool definitions go to the candidate as they are, and the tool calls the
 * model makes come back to the caller. No tool runs here and no second step follows; the caller
 * runs its tools and sends the results in its next request, as with OpenAI. Fixtures replay as
 * for any call (`APE_AI_MODE=fixture`), matched on `input`.
 */

export type { ModelMessage };

/** A tool the caller defines: the model may call it; nothing runs it here. */
export interface StepTool {
  description?: string;
  /** JSON Schema of its input; any object when unset. */
  parameters?: Record<string, unknown>;
}

export interface StepRequest {
  messages: ModelMessage[];
  tools?: Readonly<Record<string, StepTool>>;
  /** `auto` when unset; `{ tool }` makes the model call that one. */
  toolChoice?: 'auto' | 'none' | 'required' | { tool: string };
  /** JSON output: any JSON value, or one matching `schema`. */
  json?: { schema?: Record<string, unknown>; name?: string; description?: string };
  maxOutputTokens: number;
  temperature?: number;
  topP?: number;
  stopSequences?: string[];
  seed?: number;
  /** Stops the step (the caller went away): it ends `aborted`. */
  signal?: AbortSignal;
}

/** A piece of the answer as it arrives: text, or a whole tool call with its arguments as JSON. */
export type StepPiece =
  | { text: string }
  | { toolCall: { id: string; name: string; arguments: string } };

export interface StepAttempt extends Attempt {
  /** How the step ended, as the AI SDK says (`stop`, `length`, `tool-calls`, …). */
  finishReason?: string;
}

const NO_PARAMETERS = { type: 'object', properties: {} };

function toolsOf(tools: Readonly<Record<string, StepTool>>): ToolSet {
  return Object.fromEntries(
    Object.entries(tools).map(([name, t]) => [
      name,
      tool({ description: t.description, inputSchema: jsonSchema(t.parameters ?? NO_PARAMETERS) }),
    ]),
  );
}

const choiceOf = (choice: StepRequest['toolChoice']): ToolChoice<ToolSet> | undefined =>
  typeof choice === 'object' ? { type: 'tool', toolName: choice.tool } : choice;

function outputOf(json: StepRequest['json']) {
  if (!json) return {};
  const { schema, name, description } = json;
  return {
    output: schema
      ? Output.object({ schema: jsonSchema(schema), name, description })
      : Output.json({ name, description }),
  };
}

/** A tool call's arguments as the caller reads them: JSON text. */
const argumentsOf = (input: unknown) =>
  typeof input === 'string' ? input : JSON.stringify(input ?? {});

/** The step for the AI SDK: the conversation, the caller's tools, the output and settings asked. */
function callOptions(request: StepRequest) {
  const tools = request.tools && Object.keys(request.tools).length > 0 ? request.tools : undefined;
  return {
    messages: request.messages,
    // OpenAI's convention: system (and developer) messages may come anywhere.
    allowSystemInMessages: true,
    ...(tools ? { tools: toolsOf(tools), toolChoice: choiceOf(request.toolChoice) } : {}),
    ...outputOf(request.json),
    maxOutputTokens: request.maxOutputTokens,
    temperature: request.temperature,
    topP: request.topP,
    stopSequences: request.stopSequences,
    seed: request.seed,
    stopWhen: stepCountIs(1),
  };
}

/** Runs one step on one candidate. A model failure never throws: the attempt says what happened. */
export async function runStep(
  ctx: Ctx,
  config: AiConfig,
  purpose: PurposeDef,
  spec: CandidateSpec,
  request: StepRequest,
  input: unknown,
  onPiece: (piece: StepPiece) => void,
): Promise<StepAttempt> {
  const model = modelOf(ctx, config, purpose, spec, input);
  if (!model) return blank('error', `no fixture for ${purpose.key}`);
  const attempt: StepAttempt = blank('ok');
  const limits = limitsOf(spec, { input, signal: request.signal });
  try {
    const result = streamText({
      model,
      ...callOptions(request),
      abortSignal: limits.signal,
      maxRetries: 0,
      onError: () => {},
    });
    const calls = new Map();
    for await (const part of result.fullStream) {
      if (part.type === 'abort') {
        halt(attempt, limits.signal);
        continue;
      }
      record(attempt, part, calls, undefined);
      if (part.type === 'text-delta') {
        attempt.produced = true;
        onPiece({ text: part.text });
      } else if (part.type === 'tool-call') {
        attempt.produced = true;
        const call = {
          id: part.toolCallId,
          name: part.toolName,
          arguments: argumentsOf(part.input),
        };
        onPiece({ toolCall: call });
      } else if (part.type === 'finish-step') attempt.finishReason = part.finishReason;
    }
  } catch (e) {
    if (limits.signal.aborted) halt(attempt, limits.signal);
    else Object.assign(attempt, failed(e));
  } finally {
    limits.done();
  }
  return attempt;
}

/** Stopped by the caller (`aborted`) or by the time limit (`timeout`). */
function halt(attempt: Attempt, signal: AbortSignal): void {
  Object.assign(
    attempt,
    signal.reason === 'aborted'
      ? { status: 'aborted' }
      : { status: 'timeout', error: String(signal.reason) },
  );
}
