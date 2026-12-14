# AGENTS.md — opencode-snake-game

## Structure

| Path | Role |
|---|---|
| `src/index.ts` | Server plugin (`Plugin.define`, id `snake-game`): event tracking, game process, RPC |
| `src/game.ts` | Game executable resolution, CLI arguments and `GameManager` |
| `src/diagnostics.ts` | Python, executable, display and plugin checks |
| `src/settings.ts` | Defaults, validation and clamping |
| `src/rpc.ts` | Shared settings/status/diagnostics RPC contract |
| `src/settings-client.ts` | Shared settings sync for the TUI and Desktop |
| `src/tui.ts` | `/snake-game` settings editor and manual controls |
| `src/gui.tsx` + `src/settings-page.tsx` + `src/debug-section.tsx` | Desktop settings page and Debug section |
| `src/debug.ts` | Capped per-user debug log |
| `src/debug-rpc.ts` + `src/debug-client.ts` | Shared debug RPC and client |
| `game/src/opencode_snake_game/` | Python game: CLI, options, lock, engine, renderer |
| `scripts/` | Build, version sync, host toolchain |

There is no configuration file. User settings live in OpenCode plugin storage
(`ctx.storage`) and are passed to the game as CLI flags. The game is installed
from PyPI (`uv tool install opencode-snake-game`) and is not bundled.

## Commands

```sh
bun install
bun run typecheck
bun test
bun run build
bun run check:package
bun run check:tarball
bun run scripts/sync-versions.ts --check

cd game
uv sync --group dev
uv run pytest
uv run ruff check . && uv run ruff format --check . && uv run mypy
```

## Conventions

- Plugin id is `snake-game`; npm package and PyPI project are
  `opencode-snake-game`.
- The plugin must never throw during setup. A missing Python install or game
  executable is reported in `/snake-game` → Diagnostics/Status, in the Desktop
  Diagnostics section and in the debug log.
- The plugin has UI on both surfaces: TUI and Desktop. Both edit the same
  `ctx.storage` settings over RPC and both show the version from `package.json`.
- When `enabled=false`, the TUI shows only Enabled, Version and Done; the
  Desktop page shows only General (Enabled) and About.
- Keep the Python CLI flags in sync with `buildArgs` in `src/game.ts`.
- Settings ranges exist in both `sanitizeSettings` and the TUI prompts; change
  them together.
- `session.execution.*` is the primary busy signal; `session.status` and
  `session.idle` are fallbacks. A game owned by a session is stopped only when
  the tracked set is empty. A manual game is not stopped by session events.
- Debug logs must never contain prompts, session content or credentials.

## Release flow

1. Update the version in `package.json`, then run
   `bun run sync:versions` to update `game/pyproject.toml` and `__version__`.
2. Run `bun run typecheck && bun test && bun run build && bun run check:package`
   and the Python checks in `game/`.
3. On the first release only, bootstrap npm and PyPI with a temporary token and
   then configure trusted publishing (see CONTRIBUTING).
4. Trigger `create_draft_release` → creates `release/vX.Y.Z` + a draft release.
5. Publishing the draft triggers `npm` and `pypi`.

Never publish to npm or PyPI, or create a release tag, without explicit
authorization.

## Platform notes

- Linux: XShape for per-element transparency and click-through; X11/XWayland
  only. `prctl(PR_SET_PDEATHSIG)` kills the game if the server dies.
- macOS: NSWindow clear background; no per-element click-through.
- Windows: unsupported; no renderer backend.
- One game instance at a time, guarded by `fcntl.flock` in `$XDG_RUNTIME_DIR`.
- The game is installed from PyPI (`uv tool install opencode-snake-game`); the
  plugin never bundles a Python runtime.
