"""Game options.

There is no configuration file: the plugin stores user settings in the
OpenCode plugin storage and passes them to the game as command-line flags.
Manual runs use these defaults.
"""

from dataclasses import dataclass

DEFAULT_OPACITY = 0.6
DEFAULT_TICK_MS = 80
DEFAULT_CELL_SIZE = 32
DEFAULT_INITIAL_LETTERS = 10
DEFAULT_LETTER_COUNT = 100
DEFAULT_SPAWN_INTERVAL_MS = 3_000
DEFAULT_MAX_LIFETIME_MS = 900_000


@dataclass(frozen=True, slots=True)
class GameOptions:
    """Everything the renderer needs to start one game."""

    opacity: float = DEFAULT_OPACITY
    tick_ms: int = DEFAULT_TICK_MS
    cell_size: int = DEFAULT_CELL_SIZE
    initial_letters: int = DEFAULT_INITIAL_LETTERS
    letter_count: int = DEFAULT_LETTER_COUNT
    spawn_interval_ms: int = DEFAULT_SPAWN_INTERVAL_MS
    max_lifetime_ms: int = DEFAULT_MAX_LIFETIME_MS
