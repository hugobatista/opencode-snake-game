# OpenCode Desktop GUI

The Desktop part is a zero-build Psychoscript folder in `gui/`, exposed as the
fixed package export `./gui-experimental` → `./gui/plugin.toml`. OpenCode
Desktop 2.6 loads the folder directly; there is no Vite, Solid JSX build or
CommonJS bundle.

## What it provides

- **Settings → Snake game** and the **Snake game settings** command.
- The same server-stored settings as the TUI (`/snake-game`), synchronized over
  the `snake-game.control` RPC with debounced optimistic writes, own-echo
  suppression, skip-and-refresh while writes are pending, reconnect refresh and
  active-server isolation.
- Play/Stop with live `statusChanged` events, diagnostics, the Debug section
  (toggle, path/size, copy, reveal with copy fallback, clear) and About rows
  for the server-provided version and status.

## Manifest and capability

`gui/plugin.toml` targets contract `1.21` and declares only
`capabilities = ["server-write"]`. `Server.RpcAsync` and mutating server
requests require this capability. The GUI uses it for the control RPC
(`get`, `set`, `reset`, `version`, `status`, `play`, `stop`, `diagnose`) and
the debug RPC (`info`, `clear`). It does not use `process`, `network`,
`workspace-write`, `clipboard-read` or any other privileged capability; copying
a path writes to the clipboard through `System.CopyText`.

Before first use, the Desktop trust prompt shows the manifest folder's
provenance and every requested capability. Approval is bound to the SHA-256
hash of the files in `gui/`; changing any GUI file asks again. Disable the GUI
in **Settings → Extensions → Plugins**, or remove the package with
`opencode plugin remove opencode-snake-game`.

## Local sidecar and remote servers

The Desktop GUI loads from the local OpenCode sidecar only. If the package is
installed only on a remote server, that server still exposes the server and TUI
parts, but the remote session does not get a Desktop settings page. Install the
package in the local configuration to use the GUI locally.

## Shared pure kernel

Psychoscript imports may only come from inside the manifest folder (plus
`@opencode/plugin`, `@opencode/ui` and documented runtime helpers). The pure
logic shared by the GUI, server and TUI therefore lives in `gui/lib/`:

- `settings.ts` — defaults, limits, sanitization and envelopes.
- `contracts.ts` — pure RPC schemas, IDs and TypeScript types.
- `rpc.ts`, `parse.ts`, `format.ts`, `settings-sync.ts` — response/event
  unwrapping and parsing, formatting and transport-agnostic synchronization.

`server/rpc.ts`, `server/debug-rpc.ts` and `tui/rpc.ts` bind the pure contracts
with `Rpc.define(...)` in their own host modules. The GUI never imports server
or TUI code. `gui/lib/` is pure: relative imports only, with no npm, Node/Bun,
DOM, `@opencode/client`, `solid-js`, `effect` or host APIs.

`init.tsx` uses ESM imports for local modules, but exports the window half
through CommonJS `module.exports = plugin.defineWindow(...)`: the host verifies
`__half` on `module.exports` directly, while an ESM default export would be
lowered to `exports.default` and rejected.

## Upgrading from the legacy GUI

The 2.5 GUI (`dist/gui-experimental.cjs`) is removed in 0.2.0; the last legacy
release is frozen as `opencode-snake-game@0.1.0` for OpenCode `< 2.6.0`.
OpenCode's background service caches `package.json` entrypoints at startup, so
after changing exports or upgrading from the legacy bundle restart the service
(`opencode service restart` or stop/start the service/app), not only the
Desktop window. Stale logs show `Unsupported ./gui-experimental target` or
`ignoring invalid ./gui-experimental export` pointing at the old
`dist/gui-experimental.cjs`.
