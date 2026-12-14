# AGENTS.md — opencode-snake-game

## Structure

| Path | Role |
|---|---|
| `src/index.ts` | Server plugin (`Plugin.define`, id `snake-game`): event tracking, game process, RPC |
| `src/game.ts` | Binary resolution, CLI arguments and `GameManager` |
| `src/settings.ts` | Defaults, validation and clamping |
| `src/rpc.ts` | Shared settings/status RPC contract |
| `src/tui.ts` | `/snake-game` settings editor and manual controls |
| `src/debug.ts` | Capped per-user debug log |
| `game/src/opencode_snake_game/` | Python game: CLI, options, lock, engine, renderer |
| `game/packaging/opencode-snake-game.spec` | PyInstaller one-file build |
| `packages/<platform>/` | npm platform packages that carry the binary |
| `scripts/` | Build, packaging, version sync, host toolchain |

There is no configuration file. User settings live in OpenCode plugin storage
(`ctx.storage`) and are passed to the game as CLI flags.

## Commands

```sh
bun install
bun run typecheck
bun test
bun run build
bun run check:package
bun run check:tarball
bun run scripts/sync-versions.ts --check
bun run build:binary linux-x64   # or darwin-arm64 / darwin-x64

cd game
uv sync --group dev
uv run pytest
uv run ruff check . && uv run ruff format --check . && uv run mypy
```

## Conventions

- Plugin id is `snake-game`; npm package and PyPI project are
  `opencode-snake-game`.
- The plugin must never throw during setup. A missing game binary is reported in
  `/snake-game` → Status and in the debug log.
- Keep the Python CLI flags in sync with `buildArgs` in `src/game.ts`.
- Settings ranges exist in both `sanitizeSettings` and the TUI prompts; change
  them together.
- `session.execution.*` is the primary busy signal; `session.status` and
  `session.idle` are fallbacks. A game owned by a session is stopped only when
  the tracked set is empty. A manual game is not stopped by session events.
- Debug logs must never contain prompts, session content or credentials.

## Release flow

1. Update the version in `package.json`, then run
   `bun run sync:versions` to update the platform packages, `game/pyproject.toml`
   and `__version__`.
2. Run `bun run typecheck && bun test && bun run build && bun run check:package`
   and the Python checks in `game/`.
3. Trigger `create_draft_release` → creates `release/vX.Y.Z` + a draft release.
4. Publishing the draft triggers `npm` (platform packages first, then the root
   package) and `pypi`.
5. Build the macOS binaries on the release runners; test the overlay manually
   before publishing.

Never publish to npm or PyPI, or create a release tag, without explicit
authorization.

## Platform notes

- Linux: XShape for per-element transparency and click-through; X11/XWayland
  only. `prctl(PR_SET_PDEATHSIG)` kills the game if the server dies.
- macOS: NSWindow clear background; no per-element click-through.
- Windows: unsupported; no renderer backend.
- One game instance at a time, guarded by `fcntl.flock` in `$XDG_RUNTIME_DIR`.
