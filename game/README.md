# opencode-snake-game (game engine)

The standalone Python game behind the OpenCode plugin. It opens a transparent,
always-on-top snake overlay and eats the OPENCODE letters.

The OpenCode plugin carries a wheel of this game and runs it with `uv`; you do
not need to install this package for the plugin. For standalone use, run it
from source:

```sh
uv sync --group dev
uv run opencode-snake-game
```

Each GitHub release also attaches the built wheel; install that file directly:

```sh
uv tool install ./opencode_snake_game-<version>-py3-none-any.whl
```

The plugin itself is installed separately:

```sh
opencode plugin add opencode-snake-game
```

Options:

```sh
opencode-snake-game --opacity 0.9 --tick-ms 60 --cell-size 24 \
  --initial-letters 12 --letter-count 120 --spawn-interval-ms 2000
```

There is no configuration file. The plugin stores settings in OpenCode's plugin
storage and passes them as flags; manual runs use the defaults or the flags you
provide.

Controls: arrow keys to steer, ESC to quit. A game over closes the window after
five seconds. Only one instance can run at a time.

Linux (X11/XWayland) and macOS are supported. Wayland without XWayland falls
back to a normal window without per-element transparency.

Part of <https://github.com/hugobatista/opencode-snake-game>.
