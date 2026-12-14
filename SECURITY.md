# Security Policy

## Supported versions

The latest published version of `opencode-snake-game` receives security fixes.
Older versions are not supported; upgrade to the latest release before
reporting.

## Reporting a vulnerability

Please do not open a public issue for a security vulnerability. Use GitHub's
private vulnerability reporting:

https://github.com/hugobatista/opencode-snake-game/security/advisories/new

Include the affected plugin version, your OpenCode version, your platform, a
description of the issue, and reproduction steps. I will acknowledge the report,
coordinate a fix, and credit you in the advisory unless you prefer otherwise.

## Scope

- The plugin spawns a local game executable. It does not send anything over the
  network.
- The npm package includes a Python wheel built from this repository; npm
  provenance attests the tarball. Its runtime dependencies (`pygame`, `typer`)
  are resolved from PyPI with the bundled `constraints.txt`.
- The debug log contains lifecycle events, executable paths and errors. It never
  contains prompts, session content, command output or credentials.
- Settings are stored in OpenCode's plugin storage, scoped to the plugin ID.
