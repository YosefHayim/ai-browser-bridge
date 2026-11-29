# ai-browser-bridge

A CLI and MCP bridge that drives a web AI subscription in the Chrome profile you already use. This branch is a thin ChatGPT-first rebuild: it keeps the broad product direction, but the code lives directly in `src/` so the next slices can extend one readable pattern.

## What this slice does

- `bridge doctor` and `bridge status`: check Chrome, CDP and ngrok.
- `bridge conversations`: list or fuzzy-search ChatGPT Conversations.
- `bridge ask`: send a prompt and return the newest reply.
- `bridge connect`: publish the local MCP server through ngrok for ChatGPT plugin testing.
- `bridge serve`: expose the same ask/search abilities to a local coding agent over stdio MCP.

Both MCP directions use the MCP TypeScript SDK v2 and serve the `2026-07-28` protocol revision, with legacy stateless fallback for existing clients. There is no separate login command. Chrome 144+ remote debugging reuses the signed-in profile.

## Setup

Needs Node.js 24.11+, pnpm, Google Chrome 144+ and ngrok on `PATH`.

```bash
pnpm install
pnpm bridge doctor
```

Open `chrome://inspect/#remote-debugging`, enable remote debugging, and approve Chrome's Allow dialog when the bridge connects. Chrome 144+ asks again for each new CDP connection, so a new CLI command can need another approval. `bridge doctor` distinguishes a closed port from a session waiting for approval.

## Commands

```bash
pnpm bridge doctor
pnpm bridge status
pnpm bridge conversations --fuzzy mcp
pnpm bridge ask "summarize this branch"
pnpm bridge connect --repo /path/to/target-repo
pnpm bridge serve
```

Use `--json` with `ask` and `conversations` for machine-readable output. `connect` asks for explicit yes/no approval before `apply_patch` or `install`; `s` keeps that Tool grant for the rest of the session. All repo paths are checked against the Target repo root, including symlinks. Tool calls are rate limited and Tool output is sanitized before it reaches a model.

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

[MIT](LICENSE)
