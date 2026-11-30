# AI gateway

Every AI call and every agent run goes through the `ai` module. Nothing else imports a provider SDK; lint enforces it. One path gives one log of every call with its cost, control over what runs each job, and no dependence on one AI company.

**The requirement:** BuffCore controls which AI agents, models and versions run each purpose. A product can use Claude agents for some purposes and Google Vertex AI calls for others, and later move some to OpenAI, without code changes.

BuffCore is its own gateway: it calls providers directly, with no outside AI gateway service.

| Release | Delivers |
|---|---|
| v0.1 | Purposes, profiles on the `direct` runtime with Anthropic and Google Vertex AI (Vertex moved up from v0.3 for a tutoring app), limits (including how much the model thinks), the `ai_calls` log with cost, purpose classes, fixtures, a `locale` on every call |
| v0.3 | Streamed calls with a tool loop, the product's checks on a call, a kill switch per purpose, AI › Calls with totals and call detail |
| v0.4 | Providers called directly behind one interface: Anthropic, OpenAI and Google Vertex AI ([Providers](#providers)); up to three candidate models per profile, chosen by policy, the next taking over when one fails ([Choosing a candidate](#choosing-a-candidate)); agent runs in jobs on `direct` (the AI SDK's tool loop, any provider) and `claude-agent`; `run` with tools; switching a purpose with a replay comparison, publish and roll back ([Switching a purpose](#switching-a-purpose)); Usage and costs |
| v0.6 | The gateway over HTTP: an OpenAI-compatible endpoint any app reaches with a gateway key ([Over HTTP](#over-http-v06)) |
| When needed | Azure OpenAI, Amazon Bedrock and other providers (when a purpose needs one); outside MCP servers as agent tools (when an agent needs one); budgets and evals beyond replay comparison; embeddings, images and audio over HTTP (when a client needs them) |

## How a call runs

```
caller ──▶ ai.run({ purpose, input, refs, locale })
             ├─ reject an undeclared purpose
             ├─ check the input; names become {name}
             ├─ load the purpose's published profile
             ├─ switched off, refused, or daily cost cap reached? → fallback
             ├─ choose its candidates: those that can run here, in the profile's order
             ├─ run one: a direct call, or an agent run
             │    └─ error or timeout before any output? → the next candidate
             ├─ none answered? → fallback
             └─ write one ai_calls row per attempt (failures too)
```

Callers name a purpose, never a provider or model. Agent runs execute as jobs on the worker, never in a request path. Work in progress finishes on the profile version it started with.

**Every call carries the target `locale`** (from the request context, or the recipient's for jobs). Text written for a person (reports, summaries, support drafts) comes out in that person's language, and output checks run in every supported language ([LOCALIZATION.md](LOCALIZATION.md)).

## Streamed calls

`ai.stream()` streams a `call` on the `direct` runtime, with a tool loop:

```ts
const turn = await ai.stream(ctx, {
  purpose: 'tutor.turn',
  input: { step: 3, said: 'forty' },
  tools: {
    give_hint: defineTool({
      description: 'Show the next hint on screen.',
      input: z.object({ rung: z.number() }),
      run: ({ rung }) => hints.show(rung),
    }),
  },
  onText: (text) => send(text),
  signal, // the person interrupted: stop
}); // { text, status, fallbackUsed, callId }
```

- **Tools** are the product's plain functions, passed per call (`defineTool` types `run` from the schema). They run for real, with fixtures too. A tool's result goes to the model, so it gets the same check as the input; a tool that fails or returns contact details sends its error to the model instead.
- **Step cap:** at most `limits.maxSteps` model steps (default 5). The last step may only write, so the loop ends in words. It is the same tool loop as `run` with tools and agents ([below](#agents-and-calls-with-tools)).
- **Abort:** `signal` stops the call. It ends `aborted`, and its row logs the text it had actually produced.
- **Fallback before the first token:** if nothing comes (text or a tool call) within `limits.firstTokenMs`, or the call fails before then, the next candidate takes over ([Choosing a candidate](#choosing-a-candidate)); when none is left, the product's fallback answers through `onText` (`fallbackUsed`). Switched off, refused or capped calls go straight to the product's fallback. **After text has gone out** nothing replaces it: the call ends with its status (`error`, `timeout`) and the text so far, and the product decides.
- **Checks:** a streamed purpose returns text (no `output` schema). Its `check` runs on the whole text at the end and records `check_failed`; by then the text has gone out, so a product checks what it shows as it streams (e.g. a tutoring app: each sentence).
- **The product's own checks,** such as one that needs the turn's context, are recorded on the call: `noteChecks(ctx, callId, { check: 'reveal', passed: false }, …)` from `@buffcore/modules/ai`, after `stream` or `run` gave the `callId`. Each is a short code name (`reveal`, `copy.length`; never text) and whether the answer passed. They join the call's row in the order noted, stay when its payloads are deleted, and show in the call's detail; they don't change its status.
- **The log:** one row per attempt ([Choosing a candidate](#choosing-a-candidate)). `steps` holds each step's text and tool calls, with their results or errors; tokens and cost count the steps that finished.

## Agents and calls with tools

`assistant.ask` is the optional assistant module's operator-scoped agent purpose. Its class is `assistant: { class }` (a `personal: true` class); its profile and fixtures use the same key. It runs only in the queued assistant job, with class-filtered read tools and typed text and plan output. See [the assistant](FEATURES.md#the-in-app-assistant) for its access limits.

`ai.agent()` runs an `agent` purpose in a job on the worker, never in a request:

```ts
// In the product's job (or a generation run), with the job's context:
const review = await ai.agent(ctx, {
  purpose: 'content.qa',
  input: { item },
  tools: { read_live: defineTool({ description, input, run }) },
  refs: { run: runId },
  signal, // the job was cancelled: stop
}); // { output, status, fallbackUsed, callId }
```

- **Only in a job:** `ai.agent()` throws without `ctx.job`, so in a request. A product starts an agent by enqueueing its own job. It runs only `agent` purposes; `ai.run()` and `ai.stream()` throw for one.
- **`ai.run()` takes `tools` too:** a call with tools (e.g. a generate purpose that looks things up) runs the same loop and returns its answer.
- **One tool loop** for `run`, `stream` and `agent`: the model's steps on the purpose's profile, the product's tools running for real between them with the input check on their results, at most `limits.maxSteps` steps (default 5), the last one only writing. On `direct` it is the AI SDK's loop, on any provider.
- **The answer** is the last step's text, or, when the purpose has an `output` schema, the typed value read from it (`check_failed` when it doesn't match). The purpose's `check` runs on it. Not ok: the purpose's fallback answers, or `AiUnavailable` is thrown; a stopped agent ends `aborted` and throws.
- **The log:** one `ai_calls` row per run with its steps, each tool call with its result or error, tokens and cost. A call without tools stays a one-shot row, without steps.

### On the Claude Agent SDK (`claude-agent`)

A profile with the runtime `claude-agent` (its candidates Anthropic models only) runs an agent purpose on Anthropic's Claude Agent SDK, which starts the Claude Code CLI as a child process on the worker. That CLI could use a person's Claude.ai or Claude Code sign-in on the machine, and **a product never runs on one** ([Providers](#providers)), so every run is locked down (`ai/runtimes/claude-agent.ts`):

- **The product installs the SDK.** `@anthropic-ai/claude-agent-sdk` is an optional peer of `@buffcore/modules` (its license is Anthropic's, not open source), loaded only when a purpose runs here. A product with a `claude-agent` profile adds it to its API package's dependencies; without it each attempt fails `error` with a message naming the package, so the next candidate or the product's fallback answers.
- **The product's key, or no run.** `ANTHROPIC_API_KEY` from the product's env is passed to the CLI explicitly; without it the run is `refused` and nothing starts. The CLI gets no other part of the machine's environment than the system's paths (`PATH`, `PATHEXT`, `SystemRoot`, `COMSPEC`).
- **An empty folder of its own** per run, removed after it: the CLI's working folder, home, config (`CLAUDE_CONFIG_DIR`) and temp folder. No settings files, `CLAUDE.md`, skills or saved transcripts, and no nonessential traffic.
- **Only the product's tools,** as an in-process MCP server. No built-in tool is offered (shell, files, web, subagents), a tool not approved is denied, and a gate the CLI asks before every tool runs denies any but the product's.
- **Checked as it runs:** a CLI that reports another sign-in, or offers or calls another tool, stops the run `refused`.
- **The same contract as `direct`:** the purpose's instructions are the whole system prompt; the candidate's pinned model; `limits.maxSteps` as the CLI's turns (reaching it without an answer ends `error`, as the last step can't be made to write); typed output through the SDK's output format; `signal` and the time limit stop it; a tool's result gets the input check. The row's steps, tokens and cost come from the SDK's messages, the cost being the SDK's own unless it had to guess a model's price.
- **Fixtures** replay through the shared tool loop, as on `direct`: no SDK starts in tests. The live check, run by hand, is `packages/modules/scripts/live-ai/claude-agent.ts`: a free preflight starts the real CLI with no prompt and checks its sign-in, its tools and its folder, then with `APE_ALLOW_LIVE_AI=1` a two-tool agent runs. The CLI starts in about half a second to two seconds on a Windows PC.

## Purposes

A purpose is a named job, `<area>.<job>` (e.g. `tutor.turn`, `content.qa`, `safety.classify`), declared in a module's manifest ([MODULES.md](MODULES.md)) with:

- **a class:** what data it may receive and which providers may serve it;
- **a kind:** `call` (one request, streamed or structured output, optional tool loop) or `agent` (a multi-step run with tools).

**Core purposes** are called by BuffCore modules; the product sets their class and starting profile:

| Purpose | Kind | Used for |
|---|---|---|
| `content.generate.<kind>` | `call` or `agent` | Generation runs, one per item kind ([CONTENT_PIPELINE.md](CONTENT_PIPELINE.md)) |
| `content.qa` | `agent` | AI QA of generated items |
| `ops.weekly_summary` | `call` | The weekly summary: a page per Owner language from the week's numbers (v0.6, [AUTOMATION.md](AUTOMATION.md#drafted-replies-and-the-weekly-summary-as-built-v06)) |
| `support.draft_reply` | `call` | A report's reply, drafted in the reporter's language from the support playbook (v0.6); conversations (v0.7) |
| `marketing.draft` | `agent` | Business agents ([AUTOMATION.md](AUTOMATION.md)) |
| `i18n.translate` | `call` | Draft translations of content sets (string catalogs follow with `ape i18n translate`, v0.6); declared by `generation`, in AI QA's class (`generationModule({ qa: { class } })`), one with no personal data (e.g. a tutoring app: authoring) ([CONTENT_PIPELINE.md](CONTENT_PIPELINE.md#translations)) |
| `ai.gateway` | `call` | Every call of the gateway over HTTP, in the class the product gives it (v0.6, [Over HTTP](#over-http-v06)) |
| `embed.*` | `call` | Embeddings for matching and search |

**Product purposes** use the product's module names (e.g. a tutoring app: `tutor.turn`).

- **Output checks.** Structured output is validated against its schema. Products add code checks per purpose (e.g. a tutoring app: `no_answer_reveal`). A failure is logged as `check_failed`, and the fallback runs.
- **Adding a purpose:** follow the `ape-add-ai-purpose` skill ([AI_NATIVE.md](AI_NATIVE.md)).

## Profiles

A profile is the versioned choice of how a purpose runs (draft → published → previous):

| Field | Sets |
|---|---|
| **runtime** | `direct` (the Vercel AI SDK: calls, streaming, structured output, simple tool loops, any provider); `claude-agent` (Anthropic's Claude Agent SDK, for agents) |
| **candidates** | One to three models, each `{ provider, model }`: `anthropic`, `openai` or `google-vertex`, called directly ([Providers](#providers)), and an exact, pinned model (no "latest" aliases). A call tries them as [Choosing a candidate](#choosing-a-candidate) says |
| **choose** | The order they are tried in: `listed` (the person's order, for quality; the default), `cheapest` or `fastest` |
| **instructions** | Which version of the purpose's prompt. Prompts live in code, reviewed in pull requests. |
| **limits** | Tokens, time and cost per call; a daily cost cap per purpose; the tool loop's steps; for streamed calls, the time to the first token. Shared by the candidates, as the runtime and instructions are |

- **Starting profiles** are declared in the product's code and saved as version 1 on first use. From v0.4, profiles change in the admin console ([Switching a purpose](#switching-a-purpose)). A new prompt is a code change; choosing it is a setting.
- **Trying models before the console:** outside production, a starting profile changed in code since the code last published one is published as the next version on the purpose's first call after the change. A version published in the console stays until the code's profile changes. Evals may pass `profile` to `run` or `stream` to try another profile, only with `APE_ALLOW_LIVE_AI=1` and never in production; its rows show version 0.
- **Publishing is refused** when any candidate's provider isn't cleared for the class or has no credentials (the candidates are reviewed as a whole; a call skips such a candidate instead); the runtime doesn't fit (a `call` runs on `direct`; each agent runtime runs only its own company's models); the model isn't pinned; the instructions version isn't deployed; or the runtime, candidates, choice or instructions changed with no replay comparison run.
- **Agent tools** are those the code passes to `ai.agent()`: the product's functions; BuffCore actions through `actionTools` (v0.6), which the code names and their rules govern, so a profile holds no allowlist; and (when an agent needs them) tools from allowlisted outside MCP servers. Runtime built-in tools (shell, file system) are off. An action goes through the same function, role check, rule and audit as the admin button ([AUTOMATION.md](AUTOMATION.md#rules-and-approvals-as-built-f24)).
- **`research`** (`ai/research.ts`): a purpose with `research: true` gets its model's own web search, from the candidate's provider (Anthropic's web search, at most 5 searches a step; Vertex AI's Google Search grounding; OpenAI's web search), as the tool `research`, beside any tools the code passes, on `direct` only (a `claude-agent` profile for it is refused). No search vendor or account of BuffCore's. The pages the answer cites are kept on the row's steps (`sources`); a fixture gives them as `sources`, and a recording keeps the pages, not the searches. The row's cost counts tokens only, not a provider's search fee. The model writes its search queries from the input, and they go to the provider's search: research is for authoring purposes, never with personal data, and a child-facing class should not clear a provider for a research purpose. Live check: `scripts/live-ai/research.ts` (Vertex AI).

## Choosing a candidate

One path for `run`, `stream` and `agent` (`ai/attempt.ts`, `ai/choose.ts`):

- **Skipped:** a candidate that can't run here (its provider isn't cleared for the class, or only for development outside production; no credentials; not pinned), can't do what the call needs (call tools when it passes any, typed output when the purpose has a schema, web search for `research`, by the model catalog; a model the catalog doesn't list is trusted), or is resting. With none left the call ends `refused`, or `error` when one is resting, and the product's fallback answers.
- **Ordered by `choose`:** `listed` keeps the person's order; `cheapest` orders by price (the product's `prices`, else the catalog's) times the purpose's mean tokens in and out over its ok calls of the last 7 days (as many in as out before there are any); `fastest` by the median time of each model's ok calls for the purpose over the last 24 hours. A model without a price, or without calls in 24 hours, comes after the others; ties keep the person's order.
- **Hand-over:** each candidate runs on the profile's runtime (on `claude-agent`, a run of its own on the Agent SDK). One that fails (`error`, `timeout`) before any output hands over to the next. After output (text or a tool call) nothing replaces it, since text may have gone out or a tool may have acted: the call ends with its status. One `ai_calls` row per attempt; a row that handed over says `fallbackUsed`.
- **Resting:** a rate limit (HTTP 429) rests that candidate for 60 s, in memory per process: no call tries it until then. A server error (5xx) rests it only while another of the call's candidates can still run, so one passing error never puts a purpose with one candidate on its fallback for a minute. A `claude-agent` run reports no HTTP status, so it never rests. No blind retries.

## Over HTTP (v0.6)

With `ai-gateway` on, any app, built on BuffCore or not, uses the gateway as it would OpenAI or OpenRouter: an OpenAI client with the base URL `<api>/v1/gateway` and a gateway key ([CONNECT.md](CONNECT.md#machine-credentials-v06)). The `gateway` module serves it; the shapes are in `@buffcore/contracts/gateway`.

```ts
// Another app, with the AI SDK's OpenAI client:
const gateway = createOpenAI({ baseURL: 'https://api.example.com/v1/gateway', apiKey: GATEWAY_KEY });
const { text } = await generateText({ model: gateway.chat('anthropic/claude-haiku-5-5'), prompt });
```

- **Two routes:** `POST /chat/completions` (messages; streaming; tools and tool calls; structured output with `response_format`; `max_tokens` or `max_completion_tokens`, `temperature`, `top_p`, `stop`, `seed`; `n` is 1) and `GET /models`. Other fields are ignored, and OpenAI's newer Responses API isn't served (with the AI SDK, take `.chat(model)`). Text only: embeddings, images and audio wait until a client needs them.
- **One purpose, one class:** every call is the purpose `ai.gateway`, in the class the product gives it (`aiGateway: { class }`). The gateway can't tell what a caller sends, so that class must clear its providers for anything a key holder may send; a class's providers are the only ones its calls reach. The input check ([Privacy rules](#privacy-rules)) doesn't run here.
- **Models by catalog name** (`anthropic/…`, `openai/…`, `google-vertex/…`): `model`, then `models` (OpenRouter's convention), at most three, tried in order. Each is filtered as a profile's candidates are ([Choosing a candidate](#choosing-a-candidate)): cleared for the class, credentials set, able to call tools or write JSON when the request asks, not resting. With none left the call is refused with the reasons. A failure before any output hands over to the next; after output nothing replaces it. A name outside the catalog is not found. `GET /models` lists the catalog's models the class clears here.
- **Tools run in the caller,** as with OpenAI: the model's tool calls come back after one step (`finish_reason: "tool_calls"`) and the caller sends their results as `tool` messages. The gateway never runs a tool (`ai/step.ts`: one model step on the caller's messages).
- **Streaming** (`stream: true`): nothing is sent before the first piece of the answer, so a refusal, or a failure of every model before output, answers with its status. Then OpenAI's chunks as server-sent events (a tool call whole in one chunk), the usage last with `stream_options.include_usage`, and `data: [DONE]`. A model that stops partway ends the stream with an error event. A caller that goes away stops the model (`aborted`).
- **Limits:** `aiGateway: { limits }` over BuffCore's defaults: `maxOutputTokens` (4,096; a request asking for more, or for nothing, gets this), `timeoutMs` (two minutes a model) and `dailyCapMicroUsd` (none; all keys together, by the UTC day, with its alert as for any purpose). The gateway has no profile: each request names its models, and its rows show version 0. Rate-limited per key, as every credential is (300 requests a minute).
- **Logged as any call:** one `ai_calls` row per attempt, and per refusal (`killed`, `capped`, `refused`), with the key in `refs.gatewayKey`, so AI › Calls (`?ref=<key ID>`), the spend in Usage and costs and the kill switch `ai.gateway` work unchanged. The daily cap is checked and alerted as any purpose's, but it is the gateway's own setting: Usage and costs lists only profiles' caps. A row keeps the request's messages, tools and output format as its input, under the class's payload rules. Admin › API keys shows each key's spend this month (`GET /v1/admin/gateway/spend`, Owner). Nothing from a request reaches a log line.
- **Errors** in OpenAI's shape, `{ error: { message, type, param, code } }`, the message in the reader's language:

| Status | `code` | When |
|---|---|---|
| 400 | `invalid_request` | The body doesn't read (`param` names the field); a `tool` message answers no earlier tool call; more than three models |
| 401 | `invalid_api_key` | No gateway key, or one that is unknown, revoked or expired; an API key; a person's session |
| 403 | `model_not_allowed` | No model named can answer here, with the reasons (e.g. not cleared for the class) |
| 404 | `model_not_found` | A name outside the catalog |
| 429 | `daily_cap_reached` (type `insufficient_quota`), `rate_limit_exceeded` | The gateway's daily cap; the key's rate limit |
| 502 | `model_failed` | Every model named failed before any output; unstreamed, the answering one stopped partway |
| 503 | `switched_off`, `model_unavailable` | The kill switch `ai.gateway` is off; every model named is resting |

The live check (one call to a real provider through the gateway) waits for the owner's keys.

## Outside MCP servers as tools

When an agent needs them (none before Launch), an agent may use tools from outside MCP servers (e.g. Stripe's), the `ai` module acting as an MCP client ([CONNECT.md](CONNECT.md)).

- **An allowlist per purpose,** in the product's configuration, names the servers and tools; nothing else is reachable.
- **Class rules decide what data may flow** to an outside server, as they do for providers: a purpose never sends it a sensitive kind its class doesn't allow.
- **Logged like any tool call,** in the run's steps in `ai_calls`.

## Switching a purpose

In AI › Profiles an operator **drafts** a new version, **compares** it with the published one, and **publishes**; new calls use it, and calls already running finish on theirs. **Roll back** publishes again the version published before the current one. These are Owner writes, audited with who; publish and roll back are `alwaysHuman` and ask first. The routes are in [ADMIN_SHELL.md](ADMIN_SHELL.md#ai-v03-v04).

Example (a tutoring app): moving `content.generate.lesson` from Vertex AI to OpenAI is a draft with runtime `direct` and an OpenAI candidate on a pinned model.

- **One draft per purpose,** as its next version. A change to it clears its comparison.
- **A replay comparison** is the simple form of evals: a job on the worker in which the draft and the published version answer the same inputs through `ai.run` and `ai.agent`, each pinned to its version, shown side by side with check results, cost and time. There is no pass mark; a person decides. Its calls are logged under the comparison (`refs.replay`, and `refs.case`) and cost what calls cost. Starting again, or changing the draft, stops a comparison under way.
- **Its inputs:** the purpose's last 20 distinct logged inputs whose payloads are kept, only where the class carries no personal data; otherwise the product's test set (`AiConfig.testSets`: cases per language, each an `input` and the `tools` results it answers with) in the reader's language, else its first. **Never real personal data:** a `personal` class always uses its test set, never its logged calls.
- **The published side comes from the log** where that version answered the logged input; otherwise it runs too.
- **A replay never acts.** The product's tools never reach it: the model's tools answer from the record (the logged call's result for the same tool and input, or the test case's), otherwise "not available in a replay". Checks a product notes on a call with its context (`noteChecks`) don't run again: a replayed answer shows the purpose's own `check`.
- **Publishing is refused** as [Profiles](#profiles) says, when nothing changed, and when the runtime, candidates, choice or instructions changed with no finished comparison since; limits alone need none. **Roll back is refused** when the version given is no longer the one before, or it can no longer run here (e.g. its provider is no longer cleared).

## Purpose classes and provider policy

- **Products define classes.** A class states the sensitive kinds it may receive (`receives`, none by default; an agent gets only actions that carry no other, [AUTOMATION.md](AUTOMATION.md#dials-and-ai-drafts-as-built-v06)) and the contract terms its providers need (e.g. a tutoring app: **child-facing**, only providers cleared for children's data; **authoring**, no child data, ever). Every purpose has one class, core purposes included.
- **Provider policy** is product configuration in code: each provider's contract status and the classes it is cleared for. Clearing a provider is a reviewed change, not a click.
- **Development-only providers:** a class may also list `developmentProviders`, allowed only outside production and staging, for building with synthetic data before a provider is cleared (e.g. a tutoring app: Vertex AI for child-facing purposes while only the owner uses it, D1). Production and staging refuse them.
- **Personal classes:** `personal: true` on a class says its calls carry a person's data (de-identified, e.g. a child's turns). Opening one of its calls in AI › Calls is an audited read ([ADMIN_SHELL.md](ADMIN_SHELL.md#ai-v03-v04)).
- **Enforced** at publish and on every call. **Shown** in the console: an uncleared provider is disabled, with the reason. **Tested** on every commit: a class that allows no personal data receives none.

## The log

`ai_calls` holds one row per attempt of a call or agent run ([DATA_MODEL.md](DATA_MODEL.md)): purpose, profile version, runtime, provider, the model that served it, whether it handed over or the product's fallback ran, status (`ok`, `error`, `timeout`, `check_failed`, `killed`, `capped`, `refused`, `aborted`), input, output, steps and tool calls (streamed calls and agent runs), the product's checks, tokens, cost, latency, and references (session, run, set or inbox item, and the person as a pseudonymous ID only).

- **Payloads** (input, output, steps) are redacted per class and deleted after a product-set number of days (e.g. a tutoring app: 30). The row and its cost stay.
- **Deleting an account or profile** deletes its payloads and anonymizes its person reference.
- **Cost** is set when the row is written and never recomputed: the runtime's own reported cost where it gives one (the Claude Agent SDK does), else the product's `prices`, else BuffCore's model catalog (`MODELS`, `ai/models.ts`: each model's provider, list prices and what it supports, updated at each release); in each, the served model's price, else the candidate's model's.

## Limits and kill switches

- **Per call:** the profile's limits (e.g. a tutoring app: "800 out · 4 s · $0.01 per turn").
- **Daily cost cap per purpose:** reaching it sends further calls to the fallback (`capped`, still one row in `ai_calls`) until the next day (UTC) or until an operator raises the cap. AI › Usage and costs shows each cap beside today's spend. Reaching it opens one `alert` in Inbox › Alerts per purpose and day (v0.6; ref `daily_cap:<purpose>`, detail `{ type: 'daily_cap', purpose, day, capMicroUsd }`, never anything from a call); the next day's first call closes it by itself (`next_day`; still capped, the day's own alert opens), and so does publishing or rolling back a version (`new_version`). The check reads today's spend and the open alert in the one query the cap always cost, so a call under its cap pays nothing more; two calls reaching the cap at once open one alert.
- **Kill switch per purpose** (Operations › Kill switches, [ADMIN_SHELL.md](ADMIN_SHELL.md#operations-v01-v03-v06)): while it is off, calls go straight to the fallback (`killed`, still one row in `ai_calls`), or throw `AiUnavailable` when the purpose has none.
- **Rate limits** (and server errors, while another candidate can run) rest that candidate for 60 s: calls go to the next candidate, or to the fallback when none is left ([Choosing a candidate](#choosing-a-candidate)). No blind retries.

## Privacy rules

- **Small, typed inputs.** A runtime check rejects input containing an email address or a phone number, and any value the caller lists in `forbidden` (the person's stored name; a street address or a school when the caller lists them: the check looks for no address of its own). A phone number is a run of 10 or more digits joined by spaces, dots, dashes or brackets (301-555-0123, (301) 555-0123, +44 20 7946 0958); a line break, a time (10:30), a record ID or a dash with spaces around it (subtraction: 2.5 - 1.25) ends a run, so arithmetic and dates pass. Shorter numbers pass too (a 7-digit local number, a 9-digit national one without a country code), and so does a number written across lines; but a list of digits separated by spaces ("10 20 30 40 50", as a speech recognizer writes numbers) counts as a phone number, so a product joins such a list with commas before the call.
- **Names are placeholders.** `{name}` goes in; the real name is filled in on the way to the device.
- **Sensitive marks decide what goes out.** A marked field reaches a provider only through a class that allows its kind. Logs and error reports redact by the same marks ([PRIVACY_SECURITY.md](PRIVACY_SECURITY.md)).
- **Text, not audio.** Audio never goes to a model ([REALTIME.md](REALTIME.md)). Images go only to classes that allow them, after the product's redaction (e.g. a tutoring app: class-sync photos with location stripped and names blurred).
- **The person is a hashed reference.** A call's row keeps the person only as a keyed hash (`personId` → `person_ref`), never a raw ID. No provider is sent one: sending a hashed safety identifier to providers that take one is not built.
- **Contract terms per class** (e.g. a tutoring app: child-facing providers must allow use in a product for children, must not train on the data, and must offer zero or minimal retention).

## No lock-in

Beyond profiles: instructions belong to the product and are written to work across providers; provider-specific tools sit behind BuffCore tools (`research` for web search, e.g. a tutoring app today: Vertex search grounding; file reading through BuffCore's own text extraction); and embeddings carry their model ID, so changing the embedding model is a re-embed job.

## Providers

BuffCore is its own gateway. The `ai` module calls each provider directly with the product's own keys, and owns the choice of model, the fallbacks and the cost; no third-party router sits in between, so the log says what ran and no one else sees the prompts.

| `provider` | Credentials (env) |
|---|---|
| `anthropic` | `ANTHROPIC_API_KEY` |
| `openai` | `OPENAI_API_KEY` |
| `google-vertex` | `GOOGLE_VERTEX_API_KEY` (express mode), or `GOOGLE_VERTEX_PROJECT` (with `GOOGLE_VERTEX_LOCATION`) and Google's Application Default Credentials |

- **One interface:** each provider is a file in `ai/providers/` with its key, the env variables that hold its credentials, and how its model is made (with the Vercel AI SDK). Adding a provider is one such file, its line in the registry (`ai/providers/index.ts`), and its variables in `coreEnvSchema`.
- **Credentials** are server secrets in the env, never in the repository or database. A candidate on a provider without them refuses the profile at publish; a call skips it, and with no candidate left ends `refused`, naming the variables to set: "no credentials for openai: set OPENAI_API_KEY". Fixtures need none.
- **What a call reports:** the model that served it, as the provider names it, goes on its row, so a changed alias shows in the log. None of these providers reports a cost, so the row's cost comes from the product's prices or the model catalog.
- **Its own address:** each is called at the provider's public API (Vertex AI's from the project and location); a variable outside `coreEnvSchema`, such as `OPENAI_BASE_URL`, can't send a call elsewhere.
- **Its own time limit:** each calls through `providerFetch` (`ai/providers/fetch.ts`), Node's fetch without its own 300-second waits for headers and between chunks, so a profile's `timeoutMs` (up to 10 minutes) is the only limit: a model that thinks a long answer through before it streams isn't cut off at five minutes.
- **OpenAI** runs on its Responses API with `store: false`: OpenAI keeps no copy of a response for later retrieval.
- **Never a Claude.ai subscription in a product.** Anthropic doesn't allow it. (A developer may use their own Claude Code subscription to *build*, on their own machines.)

## Tests

| `APE_AI_MODE` | Behavior |
|---|---|
| `fixture` (default) | Answers from fixtures per purpose: the first whose `when` fits the input (each key's value exactly, but a string loosely: any case, punctuation ignored, spaces collapsed, so spoken text matches as a recognizer writes it; no `when` fits any input). No fixture throws `AiUnavailable`, so fallbacks get tested. A fixture with `model` answers only for the candidate with that model, and one with `fails` (`error`, `timeout`, `rate_limited`) fails before any output, so a profile's hand-over is tested without keys. Every call and agent run replays its fixture through the tool loop, on any runtime (on `claude-agent` no SDK starts): `toolCalls` (`[{ tool, input }]`) in a first step, or `toolSteps` (each step's tool calls in turn), where the product's tools run for real (only when the call passes tools, and never in the last step); then `output`, text word by word or typed output as JSON. |
| `record` | Live calls, saved as fixtures to `.ape/ai-fixtures/<purpose>.json` (with each step's tool calls) |
| `live` | Real providers: development server, production, evals |

Live calls in a test process (`record`, `pnpm evals`) need `APE_ALLOW_LIVE_AI=1`, and never run on pull requests. No real personal data goes into fixtures or test sets. See [TESTING.md](TESTING.md).

## Admin screens

On the [admin shell](ADMIN_SHELL.md#ai-v03-v04):

| Screen | Release | Shows and does |
|---|---|---|
| AI › Calls | v0.1; v0.3 | Every call, filtered by purpose, result and reference (`?ref=`, e.g. a session ID), with totals for the filter (calls, cost, tokens, p50 and p95 time); a call's detail shows why it ended as it did, input, steps and tool calls, output, the product's checks and the other calls of its request. Products embed the detail (`CallDetail`; e.g. a tutoring app: Lesson Studio). |
| Operations › Kill switches | v0.3 | One per purpose, plus the switches modules name |
| AI › Profiles | v0.4 | Per purpose: class, kind, published version and history. Draft, compare, publish, roll back ([Switching a purpose](#switching-a-purpose)). |
| AI › Usage and costs | v0.4 | Spend today and this month, and over the last days by day, purpose, class, provider and model, with each purpose's daily cap beside today's spend ([the route](ADMIN_SHELL.md#ai-v03-v04)); per session and per active user wait for v0.8; drill-down to IDs, never names |

Opening a call of a class marked `personal: true` (or of a purpose no module declares any more) is an audited sensitive read.

## What a product supplies

| Product supplies | e.g. a tutoring app |
|---|---|
| Purpose classes and provider policy | Child-facing and authoring; Vertex AI for authoring, and for child-facing purposes in development only (D1) |
| Its purposes, and the class of each core purpose it uses | `tutor.turn`, `classsync.extract`; `content.*` as authoring |
| Instructions and starting profiles | Content generation on Vertex AI; `content.qa` on the Claude Agent SDK |
| Output checks, fallbacks, payload retention | `no_answer_reveal`; authored lines; 30 days |
| Replay test sets, with cases per supported language | Tutor scripts with fixture learners; parent reports in English and Spanish |
