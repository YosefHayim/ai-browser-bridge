# ai-browser-bridge

**Your coding agent can't use the ChatGPT, Claude or Gemini account you already pay for. So you copy the question over, wait, and copy the answer back.**

`bridge` does that part. It opens the real chat sites in its own Chrome, signed in as you, asks, and hands the answer to your terminal, your script or your agent. No API key.

```bash
npm install -g ai-browser-bridge
bridge ask --provider duck "Why would a cron job run twice?"
```

This works before any sign-in, because Duck.ai needs no account. [Sign in once](#start) to use **ChatGPT, Claude, Gemini, Grok, Perplexity, DeepSeek and Arena**, plus Google Flow and Claude Design.

## Let two models check each other

A second model can catch what the first one missed. With `relay`, it answers the first one directly, and they go back and forth until they agree, for up to 10 rounds unless you choose another number.

```bash
bridge relay --from chatgpt --to duck "SQLite, or one JSON file per job, for a queue that two processes share?"
```

From a real run, shortened:

> **ChatGPT:** SQLite. […] Write locking handles two running instances.
>
> **Duck.ai:** I'd pick SQLite too, but "write locking handles two running instances" is incomplete: locking serializes writes; it doesn't itself make claiming correct.
>
> **ChatGPT:** Agreed. SQLite's write lock is not a job-claiming guarantee.

Built from the first answer alone, that queue could run a job twice.

## What you stop doing by hand

**Asking the same thing in four tabs.** Put the prompts in [a small list](https://github.com/YosefHayim/ai-browser-bridge/blob/main/docs/commands.md#ask-many-listjson). Bridge asks up to four at once and saves each answer to its own file.

```bash
bridge ask-many reviews.json --out ./reviews
```

**Watching a long answer being written.** Send it to ChatGPT and move on. Collect it later, or let bridge run a program or call a webhook when it is ready.

```bash
bridge ask --new --reasoning High --detach "Compare the three payment providers in our plan"
bridge wait <id that the first command printed> --out answer.md
```

**Explaining everything again in a new chat.** The chat where you solved it last month is still there. Find it by title and go on in it.

```bash
bridge conversations --fuzzy "invoice"
bridge ask --conversation "Invoice rules" "Does this still hold for refunds?"
```

**Dragging chats into projects.** Bridge moves loose ChatGPT chats into the project their title names. `--dry-run` shows you the moves first.

```bash
bridge projects file --dry-run
```

## Is this the right tool for you?

|                                  | Official API                    | A gateway that turns your login into an API | bridge                                                               |
| -------------------------------- | ------------------------------- | ------------------------------------------- | -------------------------------------------------------------------- |
| You need                         | An API key, usually paid by use | Your login                                  | Your login                                                           |
| Made for                         | Products, servers, many users   | Apps that expect an API address             | You and your agent, on your own computer                             |
| Your existing chats and projects | No                              | Depends on the gateway                      | **Search, continue, save. On ChatGPT also rename, archive, move**    |
| Things only the site has         | No                              | Depends on the gateway                      | **ChatGPT projects and scheduled tasks, Google Flow, Claude Design** |
| When a site changes its page     | **Keeps working**               | Can break until it is updated               | Can break until it is updated                                        |
| Allowed by the site's terms      | **Yes**                         | [Check first](#before-you-rely-on-it)       | [Check first](#before-you-rely-on-it)                                |

Building something for other people? Use the API.

## Start

You need Node.js 24.11 or newer, and Google Chrome 144 or newer. Firefox and Safari don't work.

```bash
npm install -g ai-browser-bridge
bridge chrome stop           # only needed if you already ran a command: it runs hidden
bridge ask --show "hello"
```

`--show` opens the bridge Chrome where you can see it. Sign in to the sites you use, on their own pages, and ask again. Later, `bridge chrome stop` closes it, and from then on it runs hidden with you still signed in. If something doesn't work, start with `bridge doctor`.

It is a separate Chrome profile. Bridge never copies cookies or passwords from your everyday Chrome.

### Give it to your agent

```bash
bridge skill install --claude     # or --codex, --grok, --path <folder>
```

Then ask in your own words: _"Get a second opinion from ChatGPT on this plan before you build it."_ Answers come back as JSON with an exit code, so the agent knows whether it worked without reading a screen.

## Before you rely on it

- **Read the terms of each site.** [OpenAI's](https://openai.com/policies/row-terms-of-use/) forbid extracting output automatically, and [Anthropic's](https://www.anthropic.com/legal/consumer-terms) forbid automated access without an API key or their permission. A site can limit or close an account. It is your account, so it is your decision.
- **Your plan's limits still count.** Every prompt is sent as you. Bridge does not get around limits or "are you human?" checks.
- **Sites change.** After a new layout, a command can stop working until bridge is updated. [Tell us which one](https://github.com/YosefHayim/ai-browser-bridge/issues).
- **Your prompts and files go to the site you ask**, and to a webhook only if you set one. There is no bridge server and no tracking. Files that look like keys or credentials are refused unless you pass `--allow-secret-file`.
- **Use it on a computer you trust.** Any program running as your user can control the bridge Chrome. [Security details](https://github.com/YosefHayim/ai-browser-bridge/blob/main/docs/commands.md#security-details)

## More

- [Every command, option and limit](https://github.com/YosefHayim/ai-browser-bridge/blob/main/docs/commands.md)
- [What each site supports](https://github.com/YosefHayim/ai-browser-bridge/blob/main/docs/commands.md#options-per-site)
- To work on bridge itself: `pnpm install`, `pnpm bridge doctor` to run it from source, and `pnpm check` before a pull request

MIT license
