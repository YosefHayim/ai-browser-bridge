# ai-browser-bridge

Drive the chat sites you are already signed in to, from the terminal. `bridge` runs ChatGPT, Claude, Gemini, Grok, Perplexity, DeepSeek, Duck.ai, Arena, Google Flow, and Claude Design in a Chrome profile it owns, and returns each reply as plain text or JSON.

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
bridge thread "bridge notes" --last --out answer.md   # newest answer, saved to a file
```

For a long reply, send it and wait for it later:

```bash
id=$(bridge ask --new --reasoning High --detach --json "research ..." | jq -r .conversation)
bridge wait "$id" --timeout 1800000 --out answer.md
```

`bridge wait` takes `--on-done <program>` (run with `BRIDGE_CONVERSATION`, `BRIDGE_STATUS` and `BRIDGE_ANSWER_PATH`, no shell) and `--webhook <https url>` (POSTs `{ conversation, status, answerPath }`; `--webhook-answer` adds the answer). Pass the same flags to `ask --detach` to wait in the background.

Notes on `wait`:

- Put a secret webhook address in `BRIDGE_WEBHOOK_URL` instead of `--webhook`, so it never shows on a command line. The Chrome hold and the `--on-done` program do not get it.
- The webhook gets `answerPath`, the full path of the saved answer on this computer.
- Give `--on-done` a full path. It gets SIGTERM after 5 minutes and SIGKILL 5 seconds later. Only the program itself is stopped; programs it starts are not.
- A background wait writes to `~/.ai-browser-bridge/wait-logs/`, readable only by you. A log keeps the answer text and is never deleted for you.
- If the hold cannot be reached, `wait` tries again; 5 failed reads in a row end it with exit 1. HTTP 401 means signed out, 403 and other refusals (of the chat or of the sign-in check) end it with exit 1, and 408, 429 and 5xx are tried again.
- A failed reply is found from ChatGPT's error wording on the open tab. Keep the chat open in Chrome, or a failed reply looks slow until the timeout. A tab opened before the newest prompt was sent does not count; reload it.

## Commands

| Command                                                                                                                                                                                 | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `doctor`, `status`                                                                                                                                                                      | Check Chrome and its debugging port. `status page` says whether the open ChatGPT page is still replying.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `ask`                                                                                                                                                                                   | Send a prompt and print the newest reply. A failed reply exits non-zero with the page's message. `--out <file>` saves the reply text and prints `{ provider, file, conversationUrl }`. `--detach` (ChatGPT) sends it and prints `{ conversation, url }`. `--dot` (ChatGPT) adds the prompt to the Dot queue and waits for Dot to finish, then prints the full answer and its reply chips as `choices`; with `--detach` it only adds the task. It refuses `--new`, `--conversation`, the model and tool flags, and other sites.                                                                                                                                                                                                                       |
| `dot add\|wait\|list\|resume\|remove\|clear`                                                                                                                                            | A queue of prompts for ChatGPT's Dot (Pro). `dot add "<prompt>"` saves a task and prints `{ task, position }`; `dot wait <task>` prints the answer when Dot is done (same `--out`, `--on-done`, `--webhook`, `--timeout` as `wait`); `dot list`, `dot remove <task>` (only unsent tasks), `dot clear` (finished tasks), `dot resume` (after a failure paused the queue). One task at a time, 3 to 10 minutes apart; at most 50 waiting tasks, 20,000 characters per prompt, 1 MB per answer. Done means Dot reported its turn as completed after our message; Dot's own posts can be part of the answer. A task that may have been sent is never sent again. Any program running as your user can add tasks, and answers are data, not instructions. |
| `ask-many <list.json>`                                                                                                                                                                  | Ask a list of `{ label, prompt, provider, new, conversation, model, reasoning, filePaths, search, research }` tasks, up to four at once; new ChatGPT tasks get their own tabs. Prints `{ label, provider, ok, reply or error }` in list order. `--out <folder>` saves each reply as `<folder>/<label>.md` (an existing file is overwritten; labels use letters, digits, spaces, - and _) and prints only `{ label, provider, ok, file, conversationUrl, error }`. `--detach` prints `{ label, conversation, url }`.                                                                                                                                                                                                                                  |
| `ask-series <list.json>`                                                                                                                                                                | Ask a list of `{ label, prompt }` ChatGPT prompts in order, in one conversation. A rerun continues after the last finished prompt; `--out` saves images as `<label>.png`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `conversations`                                                                                                                                                                         | List or search conversations. Also `rename`, `archive`, `move`, `loose`, and `history` on ChatGPT.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `thread [id or title]`                                                                                                                                                                  | Print the turns of a conversation on any site. `--last` prints only the newest answer (ChatGPT as markdown, other sites as the page shows it); `--out <file>` saves it. `--markdown` reads ChatGPT's saved copy and stays on ChatGPT.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `retry <conversation>`                                                                                                                                                                  | Click Retry on a failed ChatGPT reply in its open tab, then wait for the new answer like `ask`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `wait <conversation>`                                                                                                                                                                   | Wait for a reply sent with `ask --detach`. Exits 0 when done, 2 when ChatGPT failed to reply, 124 on timeout (run it again), 1 for other errors.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `projects`                                                                                                                                                                              | List, `create`, and `rename` ChatGPT projects. `file` moves loose chats into the project their title names; `--dry-run` previews it. Ctrl+C pauses filing after the current chat.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `tasks`, `download`, `rewind`, `connector`                                                                                                                                              | ChatGPT scheduled tasks, generated files, rewinding a turn, and connectors.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `flow ...`                                                                                                                                                                              | Google Flow: projects, clips, generate, extend, download.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `design ...`                                                                                                                                                                            | Claude Design: projects, conversations, files, share.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `skill install`, `skill remove`                                                                                                                                                         | Add or remove the bridge skill for a coding agent.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `chrome stop`                                                                                                                                                                           | Close the bridge Chrome. Your everyday Chrome stays open.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `cache prune [--confirm]`                                                                                                                                                               | Show the bridge Chrome cache size; `--confirm` deletes it while sign-ins stay. Stop the bridge Chrome first.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Add `--provider <name>` to `ask`, `conversations`, and `thread`. Add `--json` for machine-readable output. Run `bridge --help` for every command, or `bridge <command> --help` for one. |

## Providers

| Provider          | `--provider` | Ask flags                                                               |
| ----------------- | ------------ | ----------------------------------------------------------------------- |
| ChatGPT (default) | `chatgpt`    | `--model`, `--reasoning`, `--file`, `--search`, `--image`, `--research` |
| Claude            | `claude`     | `--model`, `--reasoning` (Effort), `--file`                             |
| Gemini            | `gemini`     | `--file`, `--search`, `--image`                                         |
| Grok              | `grok`       | `--file`, `--image`                                                     |
| Perplexity        | `perplexity` | `--file`, `--search`, `--research`                                      |
| DeepSeek          | `deepseek`   | `--file`, `--search`, `--research` (DeepThink)                          |
| Duck.ai           | `duck`       | `--file` (image or PDF), `--search` or `--image`                        |
| Arena (Chat)      | `arena`      | `--model`, `--file` (png, jpg, webp), `--search` or `--image`           |

`--model` and `--reasoning` take a name shown on the page. On Claude, `--reasoning` picks the Effort level (Low, Medium, High, Extra, Max); the level stays set on the account until you change it. Send only the new instruction: a prompt that mostly repeats the open thread is refused.

Replies and thread turns keep the shape the page shows: line breaks, list items on their own lines, and each code block inside a ``` fence with its language. Nothing else is turned into markdown. A reply never contains the code block's language label or Copy button text.

## Use from a coding agent

Install the skill so the agent knows the commands:

```bash
bridge skill install --claude             # ~/.claude/skills
bridge skill install --codex --project    # <repo>/.agents/skills
bridge skill install --path ./skills      # any skills folder
```
## Security

- The bridge Chrome listens for DevTools on `127.0.0.1:9333`. Any program running as your user on this computer can drive it and the sites you signed in to there, so only run the bridge on a computer you trust.
- `--cdp-url` takes only a local address (`127.0.0.1`, `localhost`, or `[::1]`).
- `~/.ai-browser-bridge` (the Chrome profile, the hold socket, and the hold key) is created readable by your user only.
- Later commands talk to the shared Chrome connection (the hold) over a local socket, or a named pipe on Windows. Before sending anything, a command checks that the hold can prove it has the key in `hold-key`. On Windows, file modes do not limit other users, so this relies on your user profile folder being closed to other users, as it is by default.
- `--file` refuses paths that look like keys or credentials, such as `~/.ssh`, `~/.aws`, `.env`, and `*.pem`. Pass `--allow-secret-file` to send one anyway. The same check runs on file paths in `ask-many` and `ask-series` lists. It matches names and folders, so treat it as a guardrail against mistakes, not a wall: a copied or renamed secret still gets through.
- `thread --out` saves the file readable by your user only. On Windows, the file takes the folder's permissions instead.
- `ask-series` saves replies under `.bridge/` in the repository and writes a `.gitignore` there so Git skips them.

## Development

```bash
pnpm install
pnpm bridge doctor   # run from source
pnpm check           # typecheck, lint, and tests
pnpm build           # bundle dist/ for npm
```

## License

MIT
