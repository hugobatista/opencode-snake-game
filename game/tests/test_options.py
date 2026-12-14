from pathlib import Path

import pytest

from opencode_snake_game.lock import InstanceLock, default_lock_path
from opencode_snake_game.options import GameOptions


def test_game_options_defaults() -> None:
    options = GameOptions()
    assert options.opacity == 0.6
    assert options.tick_ms == 80
    assert options.cell_size == 32
    assert options.initial_letters == 10
    assert options.letter_count == 100
    assert options.spawn_interval_ms == 3000
    assert options.max_lifetime_ms == 900_000


def test_game_options_are_frozen() -> None:
    options = GameOptions()
    try:
        options.opacity = 0.9  # type: ignore[misc]
    except AttributeError:
        return
    raise AssertionError("GameOptions should be immutable")


def test_default_lock_path_is_in_runtime_dir(monkeypatch) -> None:
    monkeypatch.setenv("XDG_RUNTIME_DIR", "/run/user/1234")
    assert default_lock_path() == Path(
        "/run/user/1234/opencode-snake-game.lock"
    )


def test_lock_path_falls_back_to_tmpdir(monkeypatch) -> None:
    monkeypatch.delenv("XDG_RUNTIME_DIR", raising=False)
    monkeypatch.setenv("TMPDIR", "/tmp/custom")
    assert default_lock_path() == Path("/tmp/custom/opencode-snake-game.lock")


def test_instance_lock_is_exclusive(tmp_path: Path) -> None:
    path = tmp_path / "game.lock"
    first = InstanceLock(path)
    second = InstanceLock(path)
    assert first.acquire()
    assert first.acquired
    assert not second.acquire()
    first.release()
    assert not first.acquired
    assert second.acquire()
    second.release()


def test_instance_lock_context_manager(tmp_path: Path) -> None:
    path = tmp_path / "game.lock"
    with InstanceLock(path) as lock:
        assert lock.acquired
    assert not lock.acquired


def test_acquiring_an_owned_lock_is_a_noop(tmp_path: Path) -> None:
    lock = InstanceLock(tmp_path / "game.lock")
    assert lock.acquire()
    assert lock.acquire()
    lock.release()


def test_releasing_an_unowned_lock_is_a_noop(tmp_path: Path) -> None:
    InstanceLock(tmp_path / "game.lock").release()


def test_context_manager_rejects_a_second_instance(tmp_path: Path) -> None:
    path = tmp_path / "game.lock"
    first = InstanceLock(path)
    second = InstanceLock(path)
    assert first.acquire()
    with pytest.raises(RuntimeError):
        second.__enter__()
    first.release()
