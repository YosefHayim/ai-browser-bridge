# AGENTS.md — ai-browser-bridge

Steps an agent needs in this repo. Personal code rules live in `~/Desktop/Code/private/home-agents/claude/_shared/rules/`.

## Commands

- `pnpm bridge <command>`: run the CLI from source with `tsx`.
- `pnpm dev`: watch the CLI source.
- `pnpm prod`: run the CLI without watch mode.
- `pnpm test`: Vitest, one run. `pnpm test:watch`: watch mode.
- `pnpm lint`: Biome check. `pnpm lint:fix`: write Biome fixes.
- `pnpm typecheck`: `tsc --noEmit`.
- `pnpm check`: lint, typecheck and tests. Run it once when a task is finished.

## Testing

Tests sit next to their source as `name.test.ts`. Cover the branch that decides access, data loss or a wrong reply: sandbox paths, approvals, fuzzy ranking, reply de-duplication and the MCP boundary.

## Hooks and CI

- `pnpm install` installs the git hooks. A new worktree needs it before its first commit.
- The pre-commit hook runs Biome on staged files and never writes.
- CI runs `pnpm check` on push to `main`.

## Safety

- All file operations go through sandbox validation.
- MCP Tools never run a raw shell.
- Approval is explicit: `y` once, `s` for this session, `n` to deny.
- Do not commit unless asked.
