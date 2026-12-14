# opencode-snake-game 🐍

[![GitHub Tag](https://img.shields.io/github/v/tag/hugobatista/opencode-snake-game?logo=github&label=latest)](https://go.hugobatista.com/gh/opencode-snake-game/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/hugobatista/opencode-snake-game/ci.yml?label=CI)](https://go.hugobatista.com/gh/opencode-snake-game/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/opencode-snake-game.svg)](https://www.npmjs.com/package/opencode-snake-game)
[![PyPI - Version](https://img.shields.io/pypi/v/opencode-snake-game.svg)](https://pypi.org/project/opencode-snake-game)
[![Check my other OpenCode addons](https://img.shields.io/badge/Check_my_other-OpenCode_addons-1f6feb?logo=opencode&logoColor=white)](https://github.com/stars/hugobatista/lists/my-opencode-addons)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

A transparent snake game overlay that opens while OpenCode is working and
disappears when the agent is done. You eat the OPENCODE letters. Yes, you are
literally consuming the name of the thing you are waiting on.

![Demo](docs/demo1.gif)

Agentic coding is magical until the status bar says **Thinking...** and time
grinds to a halt. `opencode-snake-game` replaces that silence with a borderless,
always-on-top snake game. No alt-tab, no context switch, no browser tab. Just
arrow keys and a reptile with an eating disorder.

*An independent project, not affiliated with or endorsed by the OpenCode team.
We just like the tool and hate waiting.*

## Features

- **Automatic:** starts when a session execution starts, stops when every
  session (including subagents) is idle.
- **Overlay:** transparent on X11/XWayland (XShape) and macOS (NSWindow), with
  the desktop visible and clickable outside the game elements.
- **One command install:** the npm package ships the game binary, so no Python
  install is needed.
- **TUI settings:** `/snake-game` edits opacity, speed, cell size, letters,
  spawn rate and the watchdog; **Play now** starts a game without a prompt.
- **Safe:** one instance at a time, a watchdog for lost idle events, and the
  game exits when the server does.
- **Provider-agnostic:** it reacts to session lifecycle events, not to a model.

## Requirements

- **OpenCode 2.4.4 or newer.** The plugin uses the V2 plugin API.
- **Linux with X11 or XWayland, or macOS.** Windows is not supported (the
  renderer has no transparent-window backend).
- **Bun** for development only.

## Install

```sh
opencode plugin add opencode-snake-game
```

Manual alternative:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["opencode-snake-game"]
}
```

Keep the package in `opencode.json(c)`, not only in `cli.json`: the TUI part
loads from the connected server and needs the server part for the shared
settings.

OpenCode reloads plugins when config changes; `/reload` forces a full reload.

Send a prompt. The game opens while the agent works and closes when it is idle.
Press `ESC` to quit early.

## Settings

The plugin stores settings in OpenCode's plugin storage and shares them with
the TUI. Open `/snake-game` (alias `/snake`), or the **Snake game settings**
command in the palette.

| Setting | Default | Description |
|---|---|---|
| `enabled` | `true` | Start the game while sessions run. Off still allows **Play now**. |
| `opacity` | `0.6` | Overlay opacity, from `0.05` to `1.0`. |
| `tickMs` | `80` | Milliseconds per snake step. Lower is faster. |
| `cellSize` | `32` | Grid cell size in pixels. |
| `initialLetters` | `10` | Letters placed when the game starts. |
| `letterCount` | `100` | Maximum letters on screen. |
| `spawnIntervalMs` | `3000` | Milliseconds between new letters. |
| `timeoutSeconds` | `900` | Watchdog: stop a session game after this long if the idle event was lost. |
| `command` | empty | Override the game binary. Empty uses the bundled binary, then PATH. |
| `debug` | `false` | Write `[snake-game]` diagnostic lines to the debug log. |

Settings changes apply to the next game. **Reset settings** restores the table.

### Status and debug log

**Status** shows whether the game is running, which binary and source the
plugin resolved, the plugin version and the last error. **Clear debug log**
empties the file. The log never includes prompts, session content or
credentials.

- Linux: `$XDG_STATE_HOME/opencode/snake-game/debug.log`, falling back to
  `~/.local/state/opencode/snake-game/debug.log`.
- macOS: `~/Library/Application Support/opencode/snake-game/debug.log`.
- The file is capped at 1 MiB and rotated to `debug.log.1`.

## How it works

The server part subscribes to `session.execution.started`,
`session.execution.succeeded`, `.failed`, `.interrupted`, `session.status` and
`session.idle`. A `Set` of running session IDs keeps the game open while any
session, including a subagent, is busy. The game is started with the settings as
CLI flags and killed with `SIGTERM` when the last session ends, the plugin
unloads or the watchdog fires.

The Python game is built into a standalone binary with PyInstaller and shipped
in platform npm packages (`opencode-snake-game-linux-x64`,
`-darwin-arm64`, `-darwin-x64`). The plugin resolves the bundled binary first,
then a configured command, then `opencode-snake-game` on `PATH` (the PyPI
install). A missing binary is reported in **Status**, never thrown.

The game takes an exclusive lock in `$XDG_RUNTIME_DIR`, so two OpenCode servers
cannot open two overlays. On Linux it also asks the kernel to terminate the
game if the server dies, and it enforces a maximum lifetime as a last resort.

## Troubleshooting

- **The game does not open.** Run `/snake-game` → **Status**. If the binary is
  not found, reinstall the plugin or set **Game command** to the absolute path
  of a game binary.
- **No transparency / no click-through.** The window uses XShape on X11. On
  Wayland the game only works through XWayland; without it, the window has no
  per-element transparency.
- **The game does not take keyboard input.** The overlay focuses itself when it
  opens. Click a visible game element to focus it again.
- **Two servers.** Only one game runs; the second exits immediately by design.

## Upgrading from `opensnake` (the old V1 project)

The old `opensnake` PyPI project and GitHub repository are deprecated. They
used the V1 plugin API and a separate daemon.

1. Remove the legacy plugin file created by `opensnake install`:
   `rm ~/.config/opencode/plugins/opensnake.ts`.
2. Remove any V1 `"plugin"` entry that points at it.
3. Install this package and re-enter your settings in `/snake-game`. The old
   `~/.config/opensnake/config.json` is ignored; there is no config file
   anymore. `gray_map` is now fixed in the renderer.

## Uninstall

```sh
opencode plugin remove opencode-snake-game
```

Settings remain in the server's plugin storage. Reset them first for a clean
slate. Removing the package does not leave a game process behind: the plugin
stops it on unload.

## Development

```sh
bun install
bun run typecheck
bun test
bun run build            # dist/index.js + dist/tui.js + declarations
bun run check:package
bun run check:tarball
```

Game (Python):

```sh
cd game
uv sync --group dev
uv run pytest
uv run ruff check . && uv run ruff format --check . && uv run mypy
uv run opencode-snake-game --opacity 0.9 --tick-ms 60
```

Standalone binary for the local platform:

```sh
bun run build:binary linux-x64   # or darwin-arm64 / darwin-x64
```

Local plugin development: build, add the absolute repository directory to
`opencode.json(c)`, and reload. A local directory with `name` and `exports`
resolves `.` (server) and `./tui`.

- `src/index.ts` — server: event tracking, process lifecycle, RPC handlers.
- `src/settings.ts` — defaults, validation and clamping.
- `src/game.ts` — binary resolution, CLI arguments and `GameManager`.
- `src/tui.ts` — `/snake-game` settings editor and manual controls.
- `src/debug.ts` — capped per-user debug log.
- `game/src/opencode_snake_game/` — engine, renderer, CLI and single-instance lock.
- `game/packaging/opencode-snake-game.spec` — PyInstaller one-file build.
- `scripts/` — build, packaging, version sync and host-toolchain helpers.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the release checklist.

## License

MIT — see [LICENSE](./LICENSE). Author: Hugo Batista
(<https://github.com/hugobatista>).
