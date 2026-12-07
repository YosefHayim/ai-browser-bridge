---
name: ai-browser-bridge
description: Ask ChatGPT, Claude, Gemini, Grok, Perplexity, DeepSeek, Duck.ai, or Arena in a signed-in Chrome through the bridge CLI or its MCP server. Use when an agent should get a second opinion from a browser-hosted model, attach local files, search or read browser conversations, sort ChatGPT projects, fan one prompt out to several sites, or drive Google Flow and Claude Design.
---

# ai-browser-bridge

The `bridge` command drives chat sites in a Chrome profile the bridge keeps at `~/.ai-browser-bridge/chrome-profile`. The first command starts that Chrome. Sign in to each site there once.

## Setup

```bash
npm install -g ai-browser-bridge
bridge doctor
```

Needs Node.js 24.11+ and Google Chrome.

## Ask a model

```bash
bridge ask "summarize this diff"                     # ChatGPT, open conversation
bridge ask --new "start fresh"
bridge ask --conversation "<id or title>" "continue"
bridge ask --provider claude --new "review this plan"
bridge ask --file ./notes.txt "read this file"
bridge ask --search "what changed today?"
bridge ask --json "reply as JSON lines"
```

- `--provider` takes chatgpt (default), claude, gemini, grok, perplexity, deepseek, duck, or arena.
- `--model` and `--reasoning` pick a choice shown on the ChatGPT page. Arena also takes `--model`.
- `--search`, `--image`, and `--research` turn on a site's tool when that site has it.
- Send only the new instruction. A prompt that mostly repeats the open thread is refused.

## Read conversations

```bash
bridge conversations --fuzzy "bridge"        # list or search
bridge thread "<id or title>"                # print the turns
bridge projects                              # ChatGPT projects
bridge projects file --dry-run               # preview moving loose chats
```

Each command takes `--provider` except `projects`.

## More commands

- `bridge fan-out <list.json>`: send several prompts to several sites at once.
- `bridge flow ...` and `bridge design ...`: Google Flow and Claude Design.
- `bridge serve`: an MCP server over stdio with the `ask_chatgpt` tool.

## Install this skill

```bash
bridge skill install --claude                # ~/.claude/skills
bridge skill install --codex --project       # <repo>/.agents/skills
bridge skill install --path ./my-skills      # any skills folder
bridge skill remove --claude
```

Pick each agent with `--claude`, `--codex`, or `--grok`. Run install again after an upgrade.
