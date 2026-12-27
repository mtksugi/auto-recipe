# Repository Guidelines

## Workflow

- Follow [CONTRIBUTING.md](CONTRIBUTING.md) for every change, including who reviews it and how stored recipe data may change.
- After any change (code, configuration, prompts, schemas, or documentation), have an agent that did not write it review it. Finish the review and address its findings before merging or reporting completion.
- Merging to `main` deploys to production. Check "マージの判断" in CONTRIBUTING.md for changes that need the owner's approval first.
- Read [docs/UI.md](docs/UI.md) before changing a screen.

## Verification

- Before running any Node.js or pnpm command, run `nvm use` so the repository's `.nvmrc` selects the pinned Node.js version. Do not use the shell's default Node.js version. If that version is missing, run `nvm install` first. Where shell state does not persist between commands, such as Claude Code cloud sessions, select it in the same command: `bash -lc 'nvm use && pnpm check'`.
- Run `pnpm check` after changing application code.
- Run `pnpm test:browser` after changing `web/`, `worker/`, or `tests/browser/`. It starts its own `wrangler dev` with an empty local store and never calls OpenAI. On a new machine, run `pnpm exec playwright install chromium` first; Claude Code cloud sessions already have the browser.
- Keep deployment out of verification; use `pnpm exec wrangler deploy --dry-run` when deployment configuration changes.

## Code Review Rules

- Flag duplicated business rules, normalization, authorization, or storage behavior when the copies could drift. Recommend an abstraction only when the code represents the same stable concept, not merely similar syntax.
- Treat user isolation, authentication, R2 key construction, and compatibility with existing recipe data as critical invariants. Report any change that can expose another user's data or make stored recipes unreadable.
- Require focused regression tests for behavior changes. Identify the specific untested failure path rather than requesting coverage mechanically.
