// The AI gateway over HTTP (the `ai-gateway` feature, AI_GATEWAY.md): OpenAI's chat completions
// and models list at `/v1/gateway`, with only the fields the gateway supports. Any OpenAI client
// works by setting the base URL and a gateway key. Other fields a client sends are ignored.
import { z } from 'zod';
import { route } from '../route.ts';

/** BuffCore's purpose for every gateway call: its kill switch, daily cap and log (`ai_calls`). */
export const GATEWAY_PURPOSE = 'ai.gateway';
/** The reference on each call's `ai_calls` row naming the gateway key (`refs.gatewayKey`). */
export const GATEWAY_KEY_REF = 'gatewayKey';
/** At most this many models a request names, `model` and `models` together. */
export const MAX_GATEWAY_MODELS = 3;

/** A model as the catalog names it: `<provider>/<model>`, e.g. `anthropic/claude-haiku-5-5`. */
const modelName = z.string().trim().min(3).max(200);

/** Text, as a string or as text parts (images and audio are not supported). */
const Content = z.union([
  z.string(),
  z.array(z.object({ type: z.literal('text'), text: z.string() })),
]);

/** A tool call the model made, as the caller sends it back in the conversation. */
export const ChatToolCall = z.object({
  id: z.string().min(1).max(200),
  type: z.literal('function'),
  function: z.object({ name: z.string().min(1).max(64), arguments: z.string() }),
});
export type ChatToolCall = z.infer<typeof ChatToolCall>;

export const ChatMessage = z.discriminatedUnion('role', [
  z.object({ role: z.literal('system'), content: Content }),
  z.object({ role: z.literal('developer'), content: Content }),
  z.object({ role: z.literal('user'), content: Content }),
  z.object({
    role: z.literal('assistant'),
    content: Content.nullish(),
    tool_calls: z.array(ChatToolCall).nullish(),
  }),
  z.object({ role: z.literal('tool'), content: Content, tool_call_id: z.string().min(1) }),
]);
export type ChatMessage = z.infer<typeof ChatMessage>;

/** A tool the caller offers the model. The gateway never runs it: its calls go back to the caller. */
export const ChatTool = z.object({
  type: z.literal('function'),
  function: z.object({
    name: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'letters, digits, _ and -, up to 64'),
    description: z.string().max(4000).optional(),
    /** JSON Schema of the arguments. */
    parameters: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ChatTool = z.infer<typeof ChatTool>;

export const ChatRequest = z.object({
  model: modelName,
  /** OpenRouter's convention: models tried after `model`, in order, when one fails before any output. */
  models: z.array(modelName).max(MAX_GATEWAY_MODELS).nullish(),
  messages: z.array(ChatMessage).min(1).max(1000),
  tools: z.array(ChatTool).max(128).nullish(),
  tool_choice: z
    .union([
      z.enum(['none', 'auto', 'required']),
      z.object({ type: z.literal('function'), function: z.object({ name: z.string() }) }),
    ])
    .nullish(),
  /** Structured output: any JSON object, or one matching a JSON Schema. */
  response_format: z
    .discriminatedUnion('type', [
      z.object({ type: z.literal('text') }),
      z.object({ type: z.literal('json_object') }),
      z.object({
        type: z.literal('json_schema'),
        json_schema: z.object({
          name: z.string().max(64),
          description: z.string().max(4000).optional(),
          schema: z.record(z.string(), z.unknown()).optional(),
        }),
      }),
    ])
    .nullish(),
  stream: z.boolean().nullish(),
  stream_options: z.object({ include_usage: z.boolean().nullish() }).nullish(),
  /** At most the gateway's own limit; more is lowered to it. */
  max_tokens: z.number().int().positive().nullish(),
  max_completion_tokens: z.number().int().positive().nullish(),
  temperature: z.number().min(0).max(2).nullish(),
  top_p: z.number().min(0).max(1).nullish(),
  stop: z.union([z.string(), z.array(z.string()).max(4)]).nullish(),
  seed: z.number().int().nullish(),
  /** One answer per request. */
  n: z.literal(1).nullish(),
});
export type ChatRequest = z.infer<typeof ChatRequest>;

export const FINISH_REASONS = ['stop', 'length', 'tool_calls', 'content_filter'] as const;
const FinishReason = z.enum(FINISH_REASONS);

export const ChatUsage = z.object({
  prompt_tokens: z.number().int(),
  completion_tokens: z.number().int(),
  total_tokens: z.number().int(),
});
export type ChatUsage = z.infer<typeof ChatUsage>;

/** A whole answer (`stream` unset or false). */
export const ChatCompletion = z.object({
  /** `chatcmpl-<request ID>`: the request's calls in AI › Calls. */
  id: z.string(),
  object: z.literal('chat.completion'),
  /** Unix seconds. */
  created: z.number().int(),
  /** The model that answered, as the catalog names it. */
  model: z.string(),
  choices: z.array(
    z.object({
      index: z.literal(0),
      message: z.object({
        role: z.literal('assistant'),
        content: z.string().nullable(),
        tool_calls: z.array(ChatToolCall).optional(),
      }),
      finish_reason: FinishReason,
    }),
  ),
  usage: ChatUsage,
});
export type ChatCompletion = z.infer<typeof ChatCompletion>;

/** One server-sent event of a streamed answer (`data: {…}`), ended by `data: [DONE]`. */
export const ChatCompletionChunk = z.object({
  id: z.string(),
  object: z.literal('chat.completion.chunk'),
  created: z.number().int(),
  model: z.string(),
  choices: z.array(
    z.object({
      index: z.literal(0),
      delta: z.object({
        role: z.literal('assistant').optional(),
        content: z.string().optional(),
        /** A whole tool call per chunk: its arguments complete. */
        tool_calls: z.array(ChatToolCall.extend({ index: z.number().int() })).optional(),
      }),
      finish_reason: FinishReason.nullable(),
    }),
  ),
  /** The last chunk, with `stream_options.include_usage`: no choices, the usage. */
  usage: ChatUsage.optional(),
});
export type ChatCompletionChunk = z.infer<typeof ChatCompletionChunk>;

/** `GET /v1/gateway/models`: the catalog's models the gateway's class clears here. */
export const GatewayModels = z.object({
  object: z.literal('list'),
  data: z.array(
    z.object({
      id: z.string(),
      object: z.literal('model'),
      /** Unix seconds; 0, as the catalog keeps no date. */
      created: z.number().int(),
      /** The provider. */
      owned_by: z.string(),
    }),
  ),
});
export type GatewayModels = z.infer<typeof GatewayModels>;

/** OpenAI's error shape, for every refusal and failure at `/v1/gateway`, streamed ones too. */
export const GatewayError = z.object({
  error: z.object({
    message: z.string(),
    type: z.string(),
    param: z.string().nullable(),
    code: z.string().nullable(),
  }),
});
export type GatewayError = z.infer<typeof GatewayError>;

/** Admin › API keys: each gateway key's spend this month (UTC), in millionths of a US dollar. */
export const getGatewaySpend = route({
  method: 'GET',
  path: '/v1/admin/gateway/spend',
  response: z.object({ spend: z.record(z.string(), z.number()) }),
  roles: ['owner'],
  name: 'get_spend',
  description:
    "Each gateway key's spend on the AI gateway this month (UTC), by key ID, in millionths of a US dollar. A key with no calls this month isn't listed.",
  closedBecause: "An operator's console action",
});
