"""Command line entry point for the game.

The OpenCode plugin spawns this binary and passes the stored settings as
flags. Manual runs use the same flags with the defaults below.
"""

import typer

from opencode_snake_game import __version__
from opencode_snake_game.lock import InstanceLock
from opencode_snake_game.options import (
    DEFAULT_CELL_SIZE,
    DEFAULT_INITIAL_LETTERS,
    DEFAULT_LETTER_COUNT,
    DEFAULT_MAX_LIFETIME_MS,
    DEFAULT_OPACITY,
    DEFAULT_SPAWN_INTERVAL_MS,
    DEFAULT_TICK_MS,
    GameOptions,
)

app = typer.Typer(add_completion=False, help=__doc__)


def _version_callback(value: bool) -> None:
    if value:
        typer.echo(f"opencode-snake-game {__version__}")
        raise typer.Exit()


@app.command()
def play(
    opacity: float = typer.Option(
        DEFAULT_OPACITY,
        "--opacity",
        min=0.05,
        max=1.0,
        help="Window opacity (0.05-1.0).",
    ),
    tick_ms: int = typer.Option(
        DEFAULT_TICK_MS,
        "--tick-ms",
        min=20,
        max=2_000,
        help="Milliseconds per snake step (lower is faster).",
    ),
    cell_size: int = typer.Option(
        DEFAULT_CELL_SIZE,
        "--cell-size",
        min=8,
        max=128,
        help="Grid cell size in pixels.",
    ),
    initial_letters: int = typer.Option(
        DEFAULT_INITIAL_LETTERS,
        "--initial-letters",
        min=0,
        max=500,
        help="Letters placed when the game starts.",
    ),
    letter_count: int = typer.Option(
        DEFAULT_LETTER_COUNT,
        "--letter-count",
        min=1,
        max=500,
        help="Maximum letters on screen.",
    ),
    spawn_interval_ms: int = typer.Option(
        DEFAULT_SPAWN_INTERVAL_MS,
        "--spawn-interval-ms",
        min=250,
        max=60_000,
        help="Milliseconds between new letters.",
    ),
    max_lifetime_ms: int = typer.Option(
        DEFAULT_MAX_LIFETIME_MS,
        "--max-lifetime-ms",
        min=5_000,
        max=3_600_000,
        help="Safety exit after this many milliseconds.",
    ),
    version: bool = typer.Option(
        False,
        "--version",
        callback=_version_callback,
        is_eager=True,
        help="Show the version and exit.",
    ),
) -> None:
    """Open the transparent snake overlay."""
    del version
    options = GameOptions(
        opacity=opacity,
        tick_ms=tick_ms,
        cell_size=cell_size,
        initial_letters=min(initial_letters, letter_count),
        letter_count=letter_count,
        spawn_interval_ms=spawn_interval_ms,
        max_lifetime_ms=max_lifetime_ms,
    )

    lock = InstanceLock()
    if not lock.acquire():
        # Another server already owns the overlay; this is not an error.
        return
    try:
        from opencode_snake_game.game.renderer import Renderer

        Renderer(options).run()
    finally:
        lock.release()


def main() -> None:
    app()
