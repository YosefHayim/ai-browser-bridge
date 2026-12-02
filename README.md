# ai-browser-bridge

A CLI and MCP bridge that drives ChatGPT in a Chrome profile the bridge keeps. This branch is a thin ChatGPT-first rebuild: it keeps the broad product direction, but the code lives directly in `src/` so the next slices can extend one readable pattern.

## What this slice does

- `bridge doctor` and `bridge status`: check Chrome, CDP and ngrok.
- `bridge conversations`: list or fuzzy-search ChatGPT Conversations.
- `bridge ask`: send a prompt and return the newest reply. `--conversation` continues an id, or a title when one conversation matches. `--model` and `--reasoning` pick a choice shown on the open page. `--new` starts another one. `--file` attaches a local file. `--search`, `--image`, and `--research` turn on Web search, Create image, or Deep research. Interactive mode prints the reply as it grows. A prompt that mostly repeats the open thread is refused. `--provider claude`, `--provider gemini`, `--provider grok`, `--provider perplexity`, and `--provider deepseek` ask that site instead. Those asks do not take `--model` or `--reasoning`. Claude takes `--file`. Gemini takes `--file`, `--search`, and `--image`. Grok takes `--file` and `--image`. Perplexity takes `--file`, `--search`, and `--research`. Deep Research stops if that account's page asks to upgrade. DeepSeek takes `--file` and `--search`, and `--research` turns on DeepThink. `--provider duck` and `--provider arena` ask those sites too. Duck.ai takes `--file`, `--search`, and `--image`. Its file control attaches an image or a PDF. Search and image are separate tools, so one ask uses one of them. Arena stays on Chat and takes `--model`, `--file`, `--search`, and `--image`. Its file control accepts a png, jpg, or webp. Search and image are separate modalities, so one ask uses one of them. A plain ask uses Text. Code, Auto, and Agent stay on the Arena page.
- `bridge conversations --provider gemini` and `bridge thread --provider gemini` read that site. The same flags work for claude, grok, perplexity, deepseek, duck, and arena. An omitted provider stays ChatGPT. `projects` and `connect` stay on ChatGPT.
- `bridge thread`: print the turns on the open page. Pass an id or a title to open that conversation first.
- `bridge projects`: list projects, including ones that are not open. `create` and `rename` edit them. `file` moves a loose chat whose title contains one project name. It scrolls for the next screen of chats until a screen comes back short. `--scrolls` caps how many screens to load. `--dry-run` prints the matches and moves nothing. Nothing is deleted.
- `bridge connect`: publish the local MCP server through ngrok for ChatGPT plugin testing.
- `bridge serve`: expose the same ask/search abilities to a local coding agent over stdio MCP. `ask_chatgpt` continues the active conversation. When the client sends a progress token, each progress message is the full reply so far. Ask, search, connect, thread, and projects share one Chrome connection.
- `bridge inspect`: show the saved conversation between ChatGPT and a local agent, including the thread size and the latest local prompt. `--follow` keeps printing new lines as they are sent. `--from` keeps one local agent, such as `opencode`.
- `bridge plan`: print the latest turn whose text starts with `Plan:`.

Both MCP directions use the MCP TypeScript SDK v2 and serve the `2026-07-28` protocol revision, with legacy stateless fallback for existing clients. There is no separate login command. The bridge starts Chrome with the profile at `~/.ai-browser-bridge/chrome-profile`. Sign in to ChatGPT there once. Later commands reuse that Chrome and do not ask for debugging permission. Firefox and Safari are not tested.

## Setup

Needs **Node.js 24.11+**, **pnpm**, **Google Chrome 144+**, and **ngrok** on `PATH`. This bridge drives Chrome only. It is not tested on Firefox or Safari.

```bash
pnpm install
pnpm bridge doctor
```

The first bridge command starts Chrome on its own profile. If ChatGPT is not signed in there yet, sign in once in that window. Later commands reuse it. The bridge does not attach to the everyday Chrome inspect session, because that session asks for Allow on every new connection.

## Commands

```bash
pnpm bridge doctor
pnpm bridge status
pnpm bridge conversations --fuzzy mcp
pnpm bridge ask "summarize this branch"
pnpm bridge ask --conversation "bridge notes" "continue from the decision"
pnpm bridge ask --model "<name on the page>" --reasoning "<level on the page>" "only the new instruction"
pnpm bridge ask --new "start a new conversation"
pnpm bridge ask --provider claude --new "Reply with the single word ready."
pnpm bridge ask --provider gemini --new "Reply with the single word ready."
pnpm bridge ask --provider grok --new "Reply with the single word ready."
pnpm bridge ask --provider perplexity --new "Reply with the single word ready."
pnpm bridge ask --provider deepseek --new "Reply with the single word ready."
pnpm bridge ask --provider duck --new "Reply with the single word ready."
pnpm bridge ask --provider arena --new "Reply with the single word ready."
pnpm bridge thread --provider gemini
pnpm bridge conversations --provider gemini
pnpm bridge ask --file ./notes.txt "Reply with the single word paper."
pnpm bridge ask --search "What changed in this repo today?"
pnpm bridge ask --image "Draw a small paper boat."
pnpm bridge ask --research "Compare two ways to queue chat moves."
pnpm bridge thread
pnpm bridge projects
pnpm bridge projects create "Bridge file desk"
pnpm bridge projects rename "Bridge file check" "Bridge file desk"
pnpm bridge projects file --dry-run --scrolls 80
pnpm bridge projects file "Bridge file desk"
pnpm bridge connect --repo /path/to/target-repo
pnpm bridge serve
pnpm bridge inspect --follow
pnpm bridge inspect <conversation-id> --from opencode
pnpm bridge plan
pnpm bridge plan <conversation-id>
```

`ask` and `serve` append each prompt when it is sent and each reply when it settles to `<repo>/.bridge/sessions/exchanges.jsonl`. `inspect` reads that file and does not open Chrome. `--follow` waits for new lines until you stop it. `--json` prints the turns as JSON, one object per line while following.

Use `--json` with `ask`, `conversations`, and `inspect` for machine-readable output. `connect` asks for explicit yes/no approval before `apply_patch` or `install`; `s` keeps that Tool grant for the rest of the session. All repo paths are checked against the Target repo root, including symlinks. Tool calls are rate limited and Tool output is sanitized before it reaches a model.

## Connect ChatGPT

`bridge connect` starts a loopback MCP server, publishes it through an ngrok HTTPS tunnel, and opens [ChatGPT Plugins](https://chatgpt.com/plugins). In ChatGPT, select the plus button, choose **Add custom MCP server**, enter a name and description, and paste the printed URL including `/mcp`. Review the discovered Tools, acknowledge the risk warning, then select **Create as a plugin**. Developer Mode is not required for this flow.

ngrok is a development HTTPS tunnel for local testing. It is not OpenAI's [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels), and it does not replace the stable public HTTPS endpoint required for plugin submission.

The printed URL contains a high-entropy local bridge token because ChatGPT's custom MCP form accepts only a URL. Treat that URL as a secret. MCP clients that can set headers should prefer `Authorization: Bearer <token>` or `x-bridge-token`; the bridge accepts both. OAuth 2.1 for a real published plugin is not implemented in this slice. See the [MCP authorization spec](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) and [OpenAI MCP authentication docs](https://developers.openai.com/plugins/build/auth).

The MCP origin allowlist defaults to `https://chatgpt.com`; override it with `AI_BRIDGE_ALLOWED_ORIGINS`.

## Development

```bash
pnpm test
pnpm typecheck
pnpm lint
pnpm check
```

Tests sit next to their source. Coverage focuses on sandbox paths, approvals, rate limits, output sanitization, fuzzy search, reply reads and the MCP server.

## License

MIT
