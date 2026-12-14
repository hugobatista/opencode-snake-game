# opencode-snake-game (game engine)

The standalone Python game behind the OpenCode plugin. It opens a transparent,
always-on-top snake overlay and eats the OPENCODE letters.

The OpenCode plugin `opencode-snake-game` ships prebuilt binaries of this game,
so you normally do not install this package. Use it directly if you want to run
the overlay by hand:

```sh
uv tool install opencode-snake-game
opencode-snake-game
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
