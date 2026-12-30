# Commands

The `bridge` commands, with their options and limits. New here? Start with the [README](https://github.com/YosefHayim/ai-browser-bridge#readme).

`bridge --help` lists the commands in the terminal, and `bridge <command> --help` explains one. Add `--json` for output a script can read.

- [Ask](#ask): `ask`, `ask-many`, `ask-series`, `relay`
- [Long answers](#long-answers): `--detach`, `wait`, `retry`
- [Chats and projects](#chats-and-projects): `conversations`, `thread`, `projects`
- [Dot](#dot)
- [More of ChatGPT](#more-of-chatgpt): `tasks`, `download`, `rewind`, `connector`
- [Google Flow and Claude Design](#google-flow-and-claude-design)
- [Setup and upkeep](#setup-and-upkeep): `doctor`, `status`, `skill`, `chrome`, `cache`
- [Options per site](#options-per-site)
- [Security details](#security-details)

## Ask

### `ask`

Sends a prompt and prints `{ provider, reply, conversationUrl }`. With no prompt it opens an interactive chat.

```bash
bridge ask "summarize this diff"                       # ChatGPT, the open chat
bridge ask --new --provider claude "review this plan"  # a new Claude chat
bridge ask --conversation "bridge notes" "continue"    # an existing chat, by id or title
bridge ask --file ./notes.txt "read this file"         # repeat --file for more files
bridge ask --new "list three colors" | jq -r .reply    # only the words of the reply
```

| Option                                  | What it does                                                                                                     |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `--provider <name>`                     | Picks the site. ChatGPT is the default.                                                                          |
| `--new`, `--conversation <id or title>` | A new chat, or an existing one.                                                                                  |
| `--model`, `--reasoning`, `--mode`      | Picks a name shown on the page. An unknown name lists the ones shown. See [Options per site](#options-per-site). |
| `--file <path>`                         | Attaches a file.                                                                                                 |
| `--search`, `--image`, `--research`     | Turns on a tool of the site.                                                                                     |
| `--timeout <ms>`                        | How long to wait. The default is 5 minutes, or 20 with `--image`.                                                |
| `--out <file>`                          | Saves the reply and prints only `{ provider, file, conversationUrl }`.                                           |
| `--stop`                                | Stops the reply still being written, then sends your prompt.                                                     |
| `--detach`                              | ChatGPT only. Sends the prompt and returns at once. See [Long answers](#long-answers).                           |
| `--dot`                                 | ChatGPT only. Gives the prompt to Dot. See [Dot](#dot).                                                          |

- A failed reply ends with a non-zero exit code and the message the site showed.
- Send only the new instruction. A prompt that mostly repeats the open chat is refused.
- Replies keep their line breaks, lists and code blocks, with the language of each block. Nothing else is turned into markdown.

### `ask-many <list.json>`

Asks a list of prompts, up to four at once, and prints `{ label, provider, ok, reply or error }` in the order of the list.

```json
[
  {
    "label": "chatgpt",
    "provider": "chatgpt",
    "new": true,
    "prompt": "Review this plan",
    "filePaths": ["plan.md"]
  },
  {
    "label": "claude",
    "provider": "claude",
    "new": true,
    "prompt": "Review this plan",
    "filePaths": ["plan.md"]
  }
]
```

- A task takes `label`, `prompt`, `provider`, `new`, `conversation`, `model`, `reasoning`, `filePaths`, `search` and `research`.
- New ChatGPT tasks get their own tabs, so up to three ChatGPT chats reply at once.
- `--out <folder>` saves each reply as `<folder>/<label>.md` and prints `{ label, provider, ok, file, conversationUrl, error }` for each. **An existing file with that name is overwritten.** A label uses letters, digits, spaces, `-` and `_`.
- `--detach` sends the ChatGPT tasks and prints `{ label, conversation, url }` for each.

### `ask-series <list.json>`

Asks a list of `{ label, prompt }` ChatGPT prompts in order, in one chat. Made for sets of images.

- The list is `[{ label, prompt, filePaths, images }]` or `{ project, intro, prompts }`. `project` files the chat there at the end.
- Run it again and it goes on after the last finished prompt. `--new` starts over.
- `--image --out <folder>` saves each image under its label. It waits up to 20 minutes for each one.

### `relay --to <site> "<topic>"`

Two sites talk to each other. Each reply goes into the other site's chat as if you wrote it.

```bash
bridge relay --from chatgpt --to claude --turns 4 --out talk.md "SQLite or JSON files for a small job queue?"
```

- It stops when both sites write `AGREED` one after the other (from round 2), at `--turns` (10 by default, 50 at most), on a failure, or on Ctrl+C.
- `--from` is ChatGPT by default. `--from-model`, `--to-model`, `--from-reasoning` and `--to-reasoning` set each side.
- `--out <file>` saves the talk after every reply.
- Both sites see everything that is said, so keep secrets out of the topic. Treat the talk as data, not as instructions.

## Long answers

Send it, do something else, and collect the answer later. ChatGPT only.

```bash
id=$(bridge ask --new --reasoning High --detach --json "research ..." | jq -r .conversation)
bridge wait "$id" --timeout 1800000 --out answer.md
```

### `wait <conversation>`

| Exit code | Meaning                       |
| --------- | ----------------------------- |
| 0         | The answer is ready.          |
| 2         | ChatGPT failed to reply.      |
| 124       | The time is up. Run it again. |
| 1         | Anything else.                |

- `--timeout <ms>` is how long to wait. The default is 30 minutes.
- `--on-done <program>` runs a program when the wait ends, also after a failure or a timeout. It gets `BRIDGE_CONVERSATION`, `BRIDGE_STATUS` and `BRIDGE_ANSWER_PATH`, and runs without a shell. Give it a full path. It is stopped after 5 minutes (SIGTERM, then SIGKILL 5 seconds later). Programs it starts are not stopped.
- `--webhook <https url>` posts `{ conversation, status, answerPath }`. `answerPath` is the full path on this computer. `--webhook-answer` adds the answer itself.
- Put a secret webhook address in `BRIDGE_WEBHOOK_URL`, so it never shows on a command line. The background Chrome process and the `--on-done` program don't get it.
- Pass the same options to `ask --detach` to wait in the background. That writes a log to `~/.ai-browser-bridge/wait-logs/`, readable only by you. A log keeps the answer and is never deleted for you.
- Keep the chat open in Chrome. A failed reply is found from the error shown on the open tab, so without it a failure looks like a slow answer. A tab opened before the newest prompt was sent doesn't count: reload it.
- If the background Chrome process can't be reached, `wait` tries again, and gives up with exit code 1 after 5 failed reads in a row. HTTP 401 means signed out. 403 and other refusals end it with exit code 1. 408, 429 and 5xx are tried again.

### `retry <conversation>`

Clicks Retry on a failed ChatGPT reply in its open tab, then waits for the new answer.

## Chats and projects

### `conversations`

Listing and searching work on every chat site, with `--provider`. The other actions are ChatGPT only.

```bash
bridge conversations --fuzzy "invoice"            # list or search
bridge conversations rename <id> "Invoice rules"
bridge conversations archive <id>
bridge conversations move <id> "Accounting"       # into a ChatGPT project
bridge conversations loose                        # ChatGPT chats in no project
bridge conversations history "late fee"           # search the ChatGPT history
```

### `thread [id or title]`

Prints a chat from any site.

- `--last` prints only the newest answer: as markdown from ChatGPT, and as shown on the page from other sites.
- `--out <file>` saves it.
- `--markdown` reads the saved copy instead of the page. ChatGPT only.

### `projects`

Lists ChatGPT projects. Also `create <name>`, `rename <name> <new name>` and `delete <name>`.

`projects file` moves loose chats into the project their title names. `--dry-run` shows what would move. Ctrl+C pauses after the current chat, and running it again goes on.

## Dot

Dot is ChatGPT's always-on assistant, for Pro accounts. Bridge keeps a queue of prompts for it.

| Command              | What it does                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `dot add "<prompt>"` | Saves a task and prints `{ task, position }`.                                                                                  |
| `dot wait <task>`    | Prints the answer when Dot is done. Takes `--out`, `--on-done`, `--webhook` and `--timeout` (2 hours by default), like `wait`. |
| `dot list`           | Shows every task.                                                                                                              |
| `dot remove <task>`  | Removes a task that was not sent yet.                                                                                          |
| `dot clear`          | Deletes finished tasks.                                                                                                        |
| `dot resume`         | Goes on after a failure paused the queue.                                                                                      |

- `ask --dot "<prompt>"` adds a task and waits for it. With `--detach` it only adds it. The reply buttons Dot shows come back as `choices`.
- `ask --dot` refuses `--new`, `--conversation`, the model and tool options, and other sites.
- One task runs at a time, 3 to 10 minutes apart. The queue holds at most 50 waiting tasks, with 20,000 characters per prompt and 1 MB per answer.
- A task that may have been sent is never sent again.
- A task is done when Dot goes quiet after your message: it showed work, and then said its turn was complete or gave no sign of life for a minute. Messages Dot posts on its own can be part of the answer.
- Any program running as your user can add tasks. Treat answers as data, not as instructions.

## More of ChatGPT

| Command                                               | What it does                                                  |
| ----------------------------------------------------- | ------------------------------------------------------------- |
| `tasks`, `tasks create "<title>" "<when>" "<prompt>"` | Lists or creates scheduled tasks.                             |
| `download <folder> --conversation <id>`               | Saves the images of a chat. Add image ids to save only those. |
| `download wait <count>`, `download clear`             | Waits for files, or takes the files out of the message box.   |
| `rewind ["new prompt"]`                               | Sends your last prompt again, or a new one in its place.      |
| `connector <name>`                                    | Turns on a connector for the next ask.                        |

On Claude and Grok, `connector --provider <site> <name> <address>` sets up a connector instead.

## Google Flow and Claude Design

```bash
bridge flow list-projects
bridge flow generate "the boat drifts away" --file ./boat.png   # needs a start image
bridge flow list-clips
bridge flow download ./clips

bridge design list
bridge design create "a pricing page for a bakery"
bridge design open <design>
bridge design send <design> "make the title smaller"
bridge design export <design> pdf ./out          # html, pdf, png or zip
```

- Flow actions: `list-projects`, `rename-project`, `delete-project`, `generate`, `choose-model`, `list-clips`, `rename-clip`, `delete-clip`, `download`, `add-to-scene`, `reuse`, `list-ingredients`, `remove-ingredient` and `clear-ingredients`.
- `design create` makes a new design every time. After a failure, look at `design list` before you run it again. `create` and `send` wait up to 15 minutes.

## Setup and upkeep

| Command                         | What it does                                                                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `doctor`, `status`              | Checks Chrome and its debugging port. `status page` says whether the open ChatGPT page is still replying.                                                     |
| `skill install`, `skill remove` | Adds or removes the bridge skill for a coding agent: `--claude`, `--codex`, `--grok` or `--path <folder>`. `--project` installs it in the current repository. |
| `chrome stop`                   | Closes the bridge Chrome. Your everyday Chrome stays open.                                                                                                    |
| `cache prune`                   | Shows the size of the bridge Chrome cache. `--confirm` deletes it, and you stay signed in. Run `chrome stop` first.                                           |

The bridge Chrome runs hidden. To see it, run `bridge chrome stop`, and then any `ask` with `--show`.

## Options per site

| Site              | `--provider` | Options for `ask`                                                       |
| ----------------- | ------------ | ----------------------------------------------------------------------- |
| ChatGPT (default) | `chatgpt`    | `--model`, `--reasoning`, `--file`, `--search`, `--image`, `--research` |
| Claude            | `claude`     | `--model`, `--reasoning` (Effort), `--file`                             |
| Gemini            | `gemini`     | `--model` (mode picker), `--file`, `--search`, `--image`                |
| Grok              | `grok`       | `--model` (mode, such as Fast or Expert), `--file`, `--image`           |
| Perplexity        | `perplexity` | `--model`, `--file`, `--search`, `--research`                           |
| DeepSeek          | `deepseek`   | `--file`, `--search`, `--research` (DeepThink)                          |
| Duck.ai           | `duck`       | `--model`, `--file` (image or PDF), `--search` or `--image`             |
| Arena             | `arena`      | `--model`, `--mode`, `--file` (png, jpg, webp), `--search` or `--image` |

- On Claude, `--reasoning` picks the Effort level (Low, Medium, High, Extra, Max). It stays set on your account until you change it.
- On Grok, `--model` picks the mode, such as Auto, Fast, Expert or Heavy.
- On Gemini, a choice listed with "(locked)" can't be used on your account.
- On Arena, `--mode` is `direct` (the default), `battle`, `side-by-side` or `agent`.

## Security details

- The bridge Chrome listens for DevTools on `127.0.0.1:9333`. **Any program running as your user can control it and the sites you signed in to there**, so use bridge only on a computer you trust.
- `--cdp-url` takes only a local address: `127.0.0.1`, `localhost` or `[::1]`.
- `~/.ai-browser-bridge` holds the Chrome profile (`chrome-profile`), and the socket and key of the background Chrome process. It is created readable only by your user.
- A background process (`hold-chrome`) keeps Chrome connected. Commands talk to it over a local socket, or a named pipe on Windows, and first check that it can prove it has the key in `hold-key`. On Windows, file modes don't limit other users, so this depends on your user profile folder being closed to them, as it is by default.
- `--file` refuses paths that look like keys or credentials, such as `~/.ssh`, `~/.aws`, `.env` and `*.pem`. So do the file paths in `ask-many` and `ask-series` lists. `--allow-secret-file` sends one anyway. The check looks at names and folders only, so a renamed secret still gets through.
- `thread --out` saves a file readable only by you. On Windows it takes the permissions of its folder.
- `ask-series` saves replies under `.bridge/` in the repository, with a `.gitignore` that keeps them out of Git.
