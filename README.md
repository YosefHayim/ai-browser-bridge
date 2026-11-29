# ai-browser-bridge

A CLI and MCP bridge that drives a web AI subscription in the Chrome profile you already use. This branch is a thin ChatGPT-first rebuild: it keeps the broad product direction, but the code lives directly in `src/` so the next slices can extend one readable pattern.

## What this slice does

- `bridge doctor` and `bridge status`: check Chrome, CDP and ngrok.
- `bridge conversations`: list or fuzzy-search ChatGPT Conversations.
- `bridge ask`: send a prompt and return the newest reply.
- `bridge connect`: publish a local MCP server through ngrok so ChatGPT can use sandboxed repo Tools.
- `bridge serve`: expose the same ask/search abilities to a local coding agent over stdio MCP.

There is no separate login command. Chrome 144+ remote debugging reuses the signed-in profile.

## Setup

Needs Node.js 24.11+, pnpm, Google Chrome 144+ and ngrok on `PATH`.

```bash
pnpm install
pnpm bridge doctor
```

Open `chrome://inspect/#remote-debugging`, enable remote debugging, and approve Chrome's Allow dialog when the bridge connects.

## Commands

```bash
pnpm bridge doctor
pnpm bridge status
pnpm bridge conversations --fuzzy mcp
pnpm bridge ask "summarize this branch"
pnpm bridge connect --repo /path/to/target-repo
pnpm bridge serve
```

Use `--json` with `ask` and `conversations` for machine-readable output. `connect` asks for explicit yes/no approval before `apply_patch` or `install`; `s` keeps that Tool grant for the rest of the session. All repo paths are checked against the Target repo root, including symlinks. The MCP origin allowlist defaults to `https://chatgpt.com`; override it with `AI_BRIDGE_ALLOWED_ORIGINS`.

## Development

```bash
pnpm test
pnpm typecheck
pnpm lint
pnpm check
```

Tests sit next to their source. Coverage focuses on sandbox paths, approvals, fuzzy search, reply reads and the MCP server.

## License

[MIT](LICENSE)
