# opencode-snake-game 🐍

[![GitHub Tag](https://img.shields.io/github/v/tag/hugobatista/opencode-snake-game?logo=github&label=latest)](https://go.hugobatista.com/gh/opencode-snake-game/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/hugobatista/opencode-snake-game/ci.yml?label=CI)](https://go.hugobatista.com/gh/opencode-snake-game/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/opencode-snake-game.svg)](https://www.npmjs.com/package/opencode-snake-game)
[![PyPI - Version](https://img.shields.io/pypi/v/opencode-snake-game.svg)](https://pypi.org/project/opencode-snake-game)
[![Renovate](https://img.shields.io/badge/renovate-enabled-brightgreen?logo=renovatebot)](https://docs.renovatebot.com)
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
- **Python game:** the npm package carries the game wheel; `uv` runs it with a
  compatible Python, so there is no separate game install.
- **TUI and Desktop settings:** `/snake-game` in the terminal and **Settings →
  Snake game** in OpenCode Desktop edit the same server-stored settings.
- **Diagnostics:** one command checks uv, Python, the bundled wheel, the display
  and the plugin configuration.
- **Safe:** one instance at a time, a watchdog for lost idle events, and the
  game exits when the server does.
- **Provider-agnostic:** it reacts to session lifecycle events, not to a model.

## Requirements

- **OpenCode 2.6.0 or newer.** The migrated package uses the 2.6 plugin API. The
  Desktop settings page requires OpenCode Desktop 2.6 or newer; the server and
  TUI parts still work on 2.6 servers.
- **uv.** The plugin uses it to run the bundled game with Python 3.13. uv can
  download a managed Python when none is installed.
- **Linux with X11 or XWayland, or macOS.** Windows is not supported (the
  renderer has no transparent-window backend).
- **Bun** for development only.

### Compatibility

| OpenCode | Package | Desktop GUI |
|---|---|---|
| `< 2.6.0` | `opencode-snake-game@0.1.0` (frozen legacy release) | Vite/Solid `.cjs` bundle |
| `>= 2.6.0` | `opencode-snake-game@0.2.2` | zero-build Psychoscript `gui/plugin.toml` |

There is no dual GUI in one package version: pin `opencode-snake-game@0.1.0`
when you still run OpenCode `< 2.6.0`. The migrated line requires OpenCode
`>= 2.6.0`.

## Install

```sh
opencode plugin add opencode-snake-game
```

The npm package includes the game wheel and a constraints file. On the first
game start, uv downloads `pygame`/`typer` and, if needed, a managed Python 3.13
into its cache. Later starts use the cache.

Manual alternative:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["opencode-snake-game"]
}
```

Optional standalone CLI:

```sh
uv tool install opencode-snake-game
opencode-snake-game
# or: pipx install opencode-snake-game
```

Keep the package in `opencode.json(c)`, not only in `cli.json`: the TUI part
loads from the connected server and needs the server part for the shared
settings.

OpenCode reloads plugins when config changes; `/reload` forces a full reload.

Send a prompt. The game opens while the agent works and closes when it is idle.
Press `ESC` to quit early. If the game does not open, run `/snake-game` →
**Diagnostics**.

### OpenCode Desktop

Open **Settings → Snake game**, or **Snake game settings** in the command
palette. The page edits the same server-stored settings as `/snake-game`, with
**Play now**, **Stop**, **Run diagnostics** and a debug log section. Changes in
either surface apply live to the other. The plugin version is shown in About
and is read from the server over RPC.

The Desktop GUI is a zero-build Psychoscript folder (`gui/`). On OpenCode
2.6.7+ it is served by the active server: Desktop reads local-path plugins from
its local sidecar and server-delivered plugins from the active remote
`opencode serve` server, and OpenCode Web loads the page server's copy. On
2.6.0 to 2.6.6 only the local sidecar loads GUI plugins.

Server-delivered GUI plugins are isolated per originating server (trust,
settings, RPC/events and sessions). A plugin from the hub/page server stays
mounted while another server is active but is confined to the hub
(`Sessions.Routed()` and `Servers.Current()` are `null`); install the plugin on
each server where you want **Settings → Snake game**. Local-path plugins
configured in Desktop's local `opencode.json(c)` keep access across the
window's servers. The GUI never uses `{ server: "*" }` filters; the 2.6.7 host
rejects wildcard subscriptions for server-delivered plugins.

The game process runs on the **server host** that runs the plugin: a plugin
installed on a remote/headless server starts the overlay on that server's
display, not on the client showing the session.

#### Permissions and trust

`gui/plugin.toml` requests one capability:

- **`server-write`** — lets the GUI call the server RPCs with
  `Server.RpcAsync`: reading/saving/resetting settings, reading the plugin
  version and status, Play/Stop, diagnostics, and debug log info/clear.

Before the plugin runs for the first time, OpenCode Desktop asks you to enable
it and lists the manifest folder's provenance and the capabilities above. The
approval is tied to the SHA-256 hash of the files in `gui/`; editing or
reinstalling the GUI asks again. Disable the GUI without uninstalling the
package with **Settings → Extensions → Plugins**, or remove the package with
`opencode plugin remove opencode-snake-game`.

See [docs/desktop.md](docs/desktop.md) for the GUI architecture, trust flow and
remote-server behaviour.

## Settings

The plugin stores settings in OpenCode's plugin storage and shares them with
the TUI and Desktop. Open `/snake-game` (alias `/snake`) or **Snake game
settings** in the palette, or use **Settings → Snake game** in OpenCode Desktop.
Changes apply live in both surfaces.

| Setting | Default | Description |
|---|---|---|
| `enabled` | `true` | Start the game while sessions run. Off stops automatic starts and hides the functional menu. |
| `opacity` | `0.6` | Overlay opacity, from `0.05` to `1.0`. |
| `tickMs` | `80` | Milliseconds per snake step. Lower is faster. |
| `cellSize` | `32` | Grid cell size in pixels. |
| `initialLetters` | `10` | Letters placed when the game starts. |
| `letterCount` | `100` | Maximum letters on screen. |
| `spawnIntervalMs` | `3000` | Milliseconds between new letters. |
| `timeoutSeconds` | `900` | Watchdog: stop a session game after this long if the idle event was lost. |
| `command` | empty | Override the game executable. Empty uses `opencode-snake-game` on PATH. |
| `debug` | `false` | Write `[snake-game]` diagnostic lines to the debug log. |

Settings changes apply to the next game. **Reset settings** restores the table.

### Diagnostics

`/snake-game` → **Run diagnostics**, or **Settings → Snake game → Diagnostics →
Run** in Desktop, checks in one step:

- the platform and display (`DISPLAY`, `WAYLAND_DISPLAY`);
- Python 3.12/3.13 on `PATH` (or `uv` managing it) and its version;
- `uv` and its version;
- the bundled game wheel and its `--version` output;
- the installed plugin version;
- the debug log path.

Each line is `✓` (ok), `!` (warning, for example Wayland without X11) or `✗`
(failure). A failure never crashes OpenCode; it only explains what to install.

### Status and debug log

**Status** shows whether the game is running, which executable and source the
plugin resolved, the plugin version and the last error. **Diagnostics** checks
Python, the game executable, the display and the plugin configuration in one
step. **Clear debug log** empties the file. The log never includes prompts,
session content or credentials.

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

The game is a Python wheel bundled inside the npm package. The plugin resolves
`opencode-snake-game` on PATH, or the command configured in `/snake-game`;
otherwise it runs the bundled wheel through `uv tool run`, pinned to Python
3.13 and the versions in `constraints.txt`. The PyPI package is a fallback for
development and a standalone CLI. A missing uv, Python or wheel is reported in
**Diagnostics** and **Status**, never thrown.

The game takes an exclusive lock in `$XDG_RUNTIME_DIR`, so two OpenCode servers
cannot open two overlays. On Linux it also asks the kernel to terminate the
game if the server dies, and it enforces a maximum lifetime as a last resort.

## Troubleshooting

- **The game does not open.** Run `/snake-game` → **Diagnostics**. It checks
  uv, Python, the bundled wheel, the display and the plugin configuration. If
  uv is missing, install it from <https://docs.astral.sh/uv/>. If the bundled
  wheel is missing, reinstall the plugin or run `uv tool install
  opencode-snake-game` and set **Game command** to its absolute path.
- **First start is slow.** uv downloads `pygame`/`typer` and, if needed, a
  managed Python 3.13 into its cache. Later starts use the cache.
- **No transparency / no click-through.** The window uses XShape on X11. On
  Wayland the game only works through XWayland; without it, the window has no
  per-element transparency.
- **The game does not take keyboard input.** The overlay focuses itself when it
  opens. Click a visible game element to focus it again.
- **Two servers.** Only one game runs; the second exits immediately by design.

## Upgrading from `opencode-snake-game@0.1.0` (OpenCode 2.5)

Version `0.2.0` replaces the legacy Vite/Solid Desktop bundle with the
zero-build Psychoscript GUI in `gui/`. It is a breaking GUI change and requires
OpenCode `>= 2.6.0`; keep `opencode-snake-game@0.1.0` pinned on older hosts.
Server settings and the TUI keep the same storage format.

OpenCode's background service caches package entrypoints from `package.json` at
startup. After installing a release that changes `exports` or the GUI target
(notably legacy `dist/gui-experimental.cjs` → `gui/plugin.toml`), restart the
service with `opencode service restart` (or stop and start the service or
Desktop app), not only the Desktop window. Otherwise the cached service keeps
resolving the old bundle and logs `Unsupported ./gui-experimental target` or
`ignoring invalid ./gui-experimental export` pointing at
`dist/gui-experimental.cjs`. A fresh service process is the reliable check.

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
stops it on unload. The Python game stays installed until you remove it:

```sh
uv tool uninstall opencode-snake-game
```

## Development

```sh
bun install
bun run typecheck        # server/TUI/root and gui/ programs
bun test
bun run build            # dist + dist/python wheel + declarations; requires uv
bun run build:ts         # server/TUI/RPC + declarations only, no uv
bun run check:package
bun run check:tarball
bun run sync:versions --check
```

Game (Python):

```sh
cd game
uv sync --group dev
uv run pytest
uv run ruff check . && uv run ruff format --check . && uv run mypy
uv run opencode-snake-game --opacity 0.9 --tick-ms 60
```

Local plugin development: build, add the absolute repository directory to
`opencode.json(c)`, and reload. A local directory with `name` and `exports`
resolves `.` (server), `./tui` and `./gui-experimental` (`gui/plugin.toml`).
The GUI is source-only: there is no Vite or GUI bundle step. For Desktop work,
use OpenCode Desktop 2.6+ with `--plugin-dir gui --plugin-hot` (or reload from
**Settings → Extensions → Plugins**), and restart the background service after
changing `package.json` exports. Point **Game command** in `/snake-game` at
`game/.venv/bin/opencode-snake-game` when the game is not on PATH.

### Source layout and shared pure kernel

OpenCode Desktop loads the GUI from the folder containing `gui/plugin.toml` and
only lets it import files inside that folder (plus `@opencode/plugin`,
`@opencode/ui` and documented runtime helpers). Pure logic shared by the GUI,
server and TUI therefore lives in `gui/lib/` as the single source:

- `gui/plugin.toml` — manifest (id `snake-game`, contract `1.21`, capability
  `server-write`), version synced with `package.json`.
- `gui/init.tsx` — Psychoscript window half: settings page, command, RPC and
  event adapters, editor echo guards and memoized rendering.
- `gui/lib/settings.ts` — defaults, validation, limits and envelope helpers.
- `gui/lib/contracts.ts` — pure RPC schemas/IDs/types for control and debug.
- `gui/lib/rpc.ts`, `gui/lib/parse.ts`, `gui/lib/format.ts`,
  `gui/lib/settings-sync.ts` — pure response/event parsing, formatting and
  transport-agnostic sync state.
- `gui/lib/` is pure: relative imports only, no Node/Bun, DOM, `@opencode/*`,
  `solid-js`, `effect` or `@opencode/client`; `test/gui-lib.test.ts` enforces
  this.
- `server/index.ts` — server: event tracking, process lifecycle, RPC handlers.
- `server/rpc.ts` and `server/debug-rpc.ts` — host `Rpc.define(...)` bindings
  over `gui/lib/contracts.ts`; the package export `./rpc` is `server/rpc.ts`.
- `server/game.ts` — executable resolution, CLI arguments and `GameManager`.
- `server/diagnostics.ts` — Python, executable, display and plugin checks.
- `server/debug.ts` — capped per-user debug log.
- `server/version.ts` — installed version from `package.json` for server/TUI.
- `tui/index.ts` — `/snake-game` settings editor and manual controls.
- `tui/rpc.ts` — the TUI's own `Rpc.define(...)` binding of the pure contract.
- `game/src/opencode_snake_game/` — engine, renderer, CLI and single-instance lock.
- `scripts/` — build, version sync and host-toolchain helpers.
- `dist/python/` — bundled game wheel and constraints generated by `bun run build`.

The server and TUI import the shared pure files in `gui/lib/` directly; the
GUI never imports server/TUI code. The package checks validate the zero-build
folder, version sync, exports and tarball.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the release checklist.

### Local CI with act

Requires [act](https://github.com/nektos/act) and a modern runner image:

```bash
act -P ubuntu-latest=catthehacker/ubuntu:act-latest -W .github/workflows/ci.yml
```

### Dependency updates

Renovate runs through the shared `renovate-orchestrator` presets used by the
other OpenCode addons. The badge above links to the Renovate documentation.
