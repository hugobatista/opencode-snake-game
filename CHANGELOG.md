# Changelog

## 0.2.0

### Changed (breaking)

- The OpenCode Desktop GUI is now a zero-build Psychoscript folder in `gui/`
  (`./gui-experimental` → `gui/plugin.toml`). The legacy Vite/Solid
  `dist/gui-experimental.cjs` bundle and its build dependencies are removed.
- OpenCode `>= 2.6.0` is required. OpenCode `< 2.6.0` must stay on the frozen
  legacy release `opencode-snake-game@0.1.0`.
- Shared pure logic (settings validation, RPC contracts, formatting and sync
  helpers) lives once in `gui/lib/`; server code moved to `server/`, TUI code to
  `tui/`. Server RPC package exports remain `dist/index.js`, `dist/tui.js` and
  `dist/rpc.js`.
- The Desktop GUI requests `capabilities = ["server-write"]`, reads the plugin
  version through the new `version` RPC method, and forwards settings/debug
  operations over server RPCs with reconnect and active-server isolation.
- Settings storage and TUI behaviour are unchanged.

### Upgrading

After installing 0.2.0, restart OpenCode's background service
(`opencode service restart` or stop/start the service or Desktop app), not only
the Desktop window. The running service caches `package.json` entrypoints and
can keep pointing at the old `dist/gui-experimental.cjs`
(`Unsupported ./gui-experimental target` or
`ignoring invalid ./gui-experimental export` in the logs).
