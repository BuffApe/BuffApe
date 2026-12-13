# Build with your agent

Build a product with the coding agent you already use.

1. **Install the agent**, with the command in the table below or as its docs say.
2. **Sign in**: run its sign-in command in a terminal, once, with your own account or key.
3. **Start it**: open the product's folder and run the agent's command there. Or run `pnpm ape ui` and pick it on the studio's Agents page ([WORKBENCH.md](WORKBENCH.md)); an agent beyond the three shown there is added from **Add an agent** first. Where Start reads **From the studio only**, the studio is the way to start it.

<!-- ape:agent-table -->
| Agent | Install | Sign in | Start | Asks before acting | Label |
|---|---|---|---|---|---|
| Codex (OpenAI) | `npm install -g @openai/codex` | `codex login` | `codex` | Yes | Tested by us (2026-11-05) |
| Claude Code (Anthropic) | `npm install -g @anthropic-ai/claude-code` | `claude`, then `/login` | `claude` | Yes | Tested by us (2026-11-05) |
| OpenCode (Anomaly) | `npm install -g opencode-ai` | `opencode auth login` | `opencode` | Yes | Not tested by us |
| GitHub Copilot CLI (GitHub) | `npm install -g @github/copilot`<br>Windows: `winget install GitHub.Copilot` | `copilot`, then `/login` | `copilot` | Yes | Works over ACP, not tested by us |
| Antigravity (Google) | `curl -fsSL https://antigravity.google/cli/install.sh \| bash`<br>Windows: `irm https://antigravity.google/cli/install.ps1 \| iex` | `agy` | `agy` | Mostly (known gaps) | Tested by us (2026-12-10) |
| Gemini CLI (Google) | `npm install -g @google/gemini-cli` | [see its docs](https://geminicli.com/docs/get-started/authentication/) | `gemini` | Yes | Works over ACP, not tested by us |
| Kimi Code (Moonshot AI) | `npm install -g @moonshot-ai/kimi-code` | [see its docs](https://moonshotai.github.io/kimi-code/en/reference/kimi-acp.html) | `kimi` | Mostly (known gaps) | Works over ACP, not tested by us |
| Qwen Code (Alibaba) | `npm install -g @qwen-code/qwen-code` | `qwen` | `qwen` | Yes | Works over ACP, not tested by us |
| CodeBuddy Code (Tencent) | `npm install -g @tencent-ai/codebuddy-code` | `codebuddy` | `codebuddy` | Not reliably: added after a warning | Works over ACP, not tested by us |
| Grok Build (xAI) | `npm install -g @xai-official/grok` | `grok login` | `grok` | Mostly (known gaps) | Works over ACP, not tested by us |
| Cline | `npm install -g cline` | `cline auth` | `cline` | Not reliably: added after a warning | Works over ACP, not tested by us |
| Kilo Code (Kilo) | `npm install -g @kilocode/cli` | `kilo auth` | `kilo` | Not reliably: added after a warning | Works over ACP, not tested by us |
| Auggie (Augment Code) | `npm install -g @augmentcode/auggie` | [see its docs](https://docs.augmentcode.com/cli/acp) | `auggie` | Not reliably: added after a warning | Works over ACP, not tested by us |
| Amp | Community adapter: [see its docs](https://github.com/tao12345666333/amp-acp) | `amp login` | From the studio only | Not reliably: added after a warning | Works over ACP, not tested by us |
| Qoder CLI (Qoder) | `npm install -g @qoder-ai/qodercli` | `qoder login` | `qoder` | Not reliably: added after a warning | Works over ACP, not tested by us |
| Factory Droid (Factory) | [see its docs](https://docs.factory.com/droid-cli/quickstart) | `droid` | `droid` | Mostly (known gaps) | Works over ACP, not tested by us |
| Goose (Block) | [see its docs](https://block.github.io/goose/) | [see its docs](https://block.github.io/goose/) | `goose` | Yes | Works over ACP, not tested by us |
| Kiro CLI (AWS) | [see its docs](https://kiro.dev/docs/cli/acp/)<br>no Windows build | `kiro-cli login` | `kiro-cli` | Not reliably: added after a warning | Works over ACP, not tested by us |
| Muse Code (Meta) | `curl -fsSL https://dev.meta.ai/install.sh \| bash`<br>Windows: `irm https://dev.meta.ai/install.ps1 \| iex` | `muse` | `muse` | Not reliably: added after a warning | Works over ACP, not tested by us |
| Mistral Vibe (Mistral AI) | `curl -LsSf https://mistral.ai/vibe/install.sh \| bash`<br>Windows: `uv tool install --python 3.14 mistral-vibe` | `vibe` | From the studio only | Not reliably: added after a warning | Works over ACP, not tested by us |
<!-- /ape:agent-table -->

**Tested by us** means a recorded live run passed on that date. The other labels mean we have not run it ourselves.

**Gemini CLI** no longer signs in with a personal Google account. It takes a Gemini API key or a Google Cloud project, as its docs say; for a personal Google account, use Antigravity.

**Direct agents.** Claude Code, Codex and OpenCode run directly, and `ape` fences `.env` files and keys for them from the product's `agents` list ([AI_NATIVE.md](AI_NATIVE.md#limits-for-coding-agents)).

**ACP agents.** The others run over the Agent Client Protocol. They can read the product's development secrets, so keep only sandbox keys in `.env`. The studio answers each request by the same rules as a direct agent's. With **Skip permission prompts** on (the default, at every level), a request the rules don't settle runs when it crosses no limit; one that crosses a limit, writes where that kind of work may not write, or that the studio cannot read is refused. With the switch off, such a request shows a card. An agent's question always comes to you as a card, and a request for a hidden file is refused before any card.

**Not on Autopilot yet.** An ACP agent runs at most at **Review**. Autopilot uses Claude Code, Codex or OpenCode.

**Checked after every turn.** An ACP agent chooses what to ask about, so after every turn the studio checks what changed. A turn that changed a guarded file, or wrote where that kind of work may not, fails, and the studio names what changed. If an agent moved main's branch, the turn fails and says why, and the studio puts the branch back when it safely can.

**Three agents by default.** The studio's Agents page shows Claude Code, Codex and OpenCode; any other is added from its one **Add an agent** list, and one that asks unreliably is added after a warning and runs at most at **You drive**. Adding or removing an agent applies once `plan/agents.md` is committed on main.

**Nothing is installed for you.** The studio never installs an agent and never downloads one; it only shows the official command.

**What a product carries for every agent:** `AGENTS.md`, its skills in `.claude/skills/` and `.agents/skills/`, and MCP settings for Gemini CLI (`.gemini/settings.json`), Antigravity (`.agents/mcp_config.json`), Grok Build (`.cursor/mcp.json`) and Kiro (`.kiro/settings/mcp.json`), written by `pnpm ape agents write`, so each finds the `ape` MCP server ([AI_NATIVE.md](AI_NATIVE.md#skills)).

**Another ACP agent** is one more row in the table (`packages/contracts/src/modules/agent-rows.ts`), with its official command from its own docs. It shows as not tested by us until a live run is recorded. After changing a row, refresh this page with `pnpm --filter @buffcore/cli docs:agents`; a test fails while the page and the table differ.

Kiro has no Windows build.
