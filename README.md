# ai-browser-bridge

Drive the chat sites you are already signed in to from a terminal or a coding agent. `bridge` runs ChatGPT, Claude, Gemini, Grok, Perplexity, DeepSeek, Duck.ai, Arena, Google Flow, and Claude Design in a Chrome profile it owns, and returns each reply as plain text or JSON.

## Requirements

- Node.js 24.11+
- Google Chrome 144+ (Firefox and Safari are not supported)

## Install

```bash
npm install -g ai-browser-bridge
bridge doctor
```

The first command starts Chrome with the profile at `~/.ai-browser-bridge/chrome-profile`. Sign in to each site there once. Later commands reuse that Chrome.

## Quick start

```bash
bridge ask "summarize this diff"                       # ChatGPT, open conversation
bridge ask --new --provider claude "review this plan"  # new Claude chat
bridge ask --conversation "bridge notes" "continue"    # by id or title
bridge ask --file ./notes.txt "read this file"
bridge conversations --fuzzy "bridge"
bridge thread "bridge notes"
```

## Commands

| Command                                    | What it does                                                                                                                         |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `doctor`, `status`                         | Check Chrome and its debugging port.                                                                                                 |
| `ask`                                      | Send a prompt and print the newest reply.                                                                                            |
| `fan-out <list.json>`                      | Run a list of `{ prompt, provider, conversation }` tasks in order and print the replies as a JSON array.                             |
| `conversations`                            | List or search conversations. Also `rename`, `archive`, `move`, `loose`, and `history` on ChatGPT.                                   |
| `thread [id or title]`                     | Print the turns of a conversation.                                                                                                   |
| `projects`                                 | List, `create`, and `rename` ChatGPT projects. `file` moves loose chats into the project their title names; `--dry-run` previews it. |
| `tasks`, `download`, `rewind`, `connector` | ChatGPT scheduled tasks, generated files, rewinding a turn, and connectors.                                                          |
| `flow ...`                                 | Google Flow: projects, clips, generate, extend, download.                                                                            |
| `design ...`                               | Claude Design: projects, conversations, files, share.                                                                                |
| `serve`                                    | MCP server over stdio with the `ask_chatgpt` tool.                                                                                   |
| `inspect`, `plan`                          | Read the saved agent exchanges, or the latest `Plan:` turn.                                                                          |
| `skill install`, `skill remove`            | Add or remove the bridge skill for a coding agent.                                                                                   |

Add `--provider <name>` to `ask`, `conversations`, and `thread`. Add `--json` for machine-readable output.

## Providers

| Provider          | `--provider` | Ask flags                                                               |
| ----------------- | ------------ | ----------------------------------------------------------------------- |
| ChatGPT (default) | `chatgpt`    | `--model`, `--reasoning`, `--file`, `--search`, `--image`, `--research` |
| Claude            | `claude`     | `--file`                                                                |
| Gemini            | `gemini`     | `--file`, `--search`, `--image`                                         |
| Grok              | `grok`       | `--file`, `--image`                                                     |
| Perplexity        | `perplexity` | `--file`, `--search`, `--research`                                      |
| DeepSeek          | `deepseek`   | `--file`, `--search`, `--research` (DeepThink)                          |
| Duck.ai           | `duck`       | `--file` (image or PDF), `--search` or `--image`                        |
| Arena (Chat)      | `arena`      | `--model`, `--file` (png, jpg, webp), `--search` or `--image`           |

`--model` and `--reasoning` take a name shown on the page. Send only the new instruction: a prompt that mostly repeats the open thread is refused.

## Use from a coding agent

Install the skill so the agent knows the commands:

```bash
bridge skill install --claude             # ~/.claude/skills
bridge skill install --codex --project    # <repo>/.agents/skills
bridge skill install --path ./skills      # any skills folder
```

Or add the MCP server to the agent's config:

```json
{
  "mcpServers": {
    "ai-browser-bridge": { "command": "bridge", "args": ["serve"] }
  }
}
```

Every ask is saved to `.bridge/sessions/exchanges.jsonl` in the repo. `bridge inspect --follow` shows it live.

## Development

```bash
pnpm install
pnpm bridge doctor   # run from source
pnpm check           # typecheck, lint, and tests
pnpm build           # bundle dist/ for npm
```

## License

MIT
