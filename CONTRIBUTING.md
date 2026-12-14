# Contributing to opencode-snake-game

Thank you for considering contributing! Before diving in, please read these
guidelines.

## Before you write any code

**Open an issue first.** For anything beyond a small bug fix, typo, or
documentation improvement, open an issue and wait for a response before writing
code. It can save you hours of work on something that will not be merged.

If an issue already exists, comment to signal your intent so work is not
duplicated.

## Pull request size

**Keep PRs small and focused on a single concern.**

- Target under ~300 lines changed (excluding lock files and generated code).
- One PR = one thing. Do not bundle a fix, a refactor and a feature.
- If a change is naturally large, split it into a chain of smaller PRs.

## Prerequisites

- **Bun** (see [bun.sh](https://bun.sh)).
- **uv** and Python 3.12 for the game.

CI reads the Bun version embedded in the latest stable OpenCode release.
`bun run check:host` compares your local Bun with the host.

## Getting started

1. Fork the repository.
2. Clone your fork and create a branch:
   ```sh
   git checkout -b fix/description-of-fix
   ```
3. Install dependencies and validate:
   ```sh
   bun install
   bun run typecheck && bun test && bun run build && bun run check:package
   cd game && uv sync --group dev && uv run pytest
   ```
4. Push and open a PR against `main`, filling in the template.

## Plugin-specific notes

- There is no configuration file. Settings live in `ctx.storage` and are edited
  in `/snake-game`; do not add a second source of truth.
- Keep `buildArgs` in `src/game.ts` in sync with the options in
  `game/src/opencode_snake_game/cli.py`.
- A missing game executable, an unsupported platform or a failed spawn must be
  reported, never thrown. OpenCode must keep working.
- The plugin has TUI and Desktop UI: change both surfaces together and test the
  shared settings round-trip in each direction.
- Session events are the product: test the subagent path and the
  `session.status` fallback when changing the lifecycle.
- The renderer is platform-specific. Say which display server, compositor and
  OpenCode version you tested in the PR.

## Pre-release checklist

```sh
bun install
bun run typecheck
bun run build            # includes dist/python wheel; requires uv
bun test
bun run check:package
bun run check:tarball
bun run scripts/sync-versions.ts --check
cd game && uv run pytest && uv run mypy && uv run ruff format --check .
```

Inspect the pack list (`dist/`, the `dist/python` wheel and constraints,
`README.md`, `LICENSE` only). Scan for secrets before `npm publish`.

To test the bundled wheel exactly as the plugin runs it:

```sh
uv tool run --python 3.13 \
  --constraints dist/python/constraints.txt \
  --from dist/python/opencode_snake_game-<version>-py3-none-any.whl \
  opencode-snake-game --version
```

### First publish

The release workflows use trusted publishing. Bootstrap each registry once
before the first automated release:

- **npm:** build, run `npm publish --access public` with a temporary token, then
  configure the trusted publisher for `npm.yml` on npmjs.com and remove the
  token.
- **PyPI:** `cd game && uv build && uv publish` with a temporary token, then
  configure the trusted publisher for `pypi.yml` on PyPI.

After both registries have the package, publishing a GitHub draft runs the
workflows without long-lived tokens.

## Response time

Reviews may take a few days depending on availability. A PR without a response
is not a rejection; a polite ping after a week is fine.

## Thank you

Every contribution makes a real difference. Thank you for improving
opencode-snake-game.
