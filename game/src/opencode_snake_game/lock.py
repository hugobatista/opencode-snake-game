"""Single-instance guard.

The plugin can be loaded by more than one OpenCode server (for example a
shared service and a standalone client). Only one transparent fullscreen
window is useful, so the game itself takes an exclusive lock and exits when
another instance already holds it.
"""

import fcntl
import os
import tempfile
from pathlib import Path

LOCK_NAME = "opencode-snake-game.lock"


def runtime_dir() -> Path:
    base = (
        os.environ.get("XDG_RUNTIME_DIR")
        or os.environ.get("TMPDIR")
        or tempfile.gettempdir()
    )
    return Path(base)


def default_lock_path() -> Path:
    return runtime_dir() / LOCK_NAME


class InstanceLock:
    """An exclusive advisory lock that lives as long as the process."""

    def __init__(self, path: Path | None = None) -> None:
        self.path = path if path is not None else default_lock_path()
        self._fd: int | None = None

    @property
    def acquired(self) -> bool:
        return self._fd is not None

    def acquire(self) -> bool:
        """Try to take the lock without blocking."""
        if self._fd is not None:
            return True
        self.path.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(self.path, os.O_CREAT | os.O_RDWR, 0o600)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            os.close(fd)
            return False
        os.ftruncate(fd, 0)
        os.write(fd, str(os.getpid()).encode())
        self._fd = fd
        return True

    def release(self) -> None:
        if self._fd is None:
            return
        try:
            fcntl.flock(self._fd, fcntl.LOCK_UN)
        finally:
            os.close(self._fd)
            self._fd = None

    def __enter__(self) -> "InstanceLock":
        if not self.acquire():
            raise RuntimeError("another game instance is running")
        return self

    def __exit__(self, *_: object) -> None:
        self.release()
