from types import SimpleNamespace
from unittest.mock import Mock, patch
from PIL import Image

from mindsetforest_tracker.quick_panel import archive_url, shortcut
from mindsetforest_tracker.main import TrackerApp
from mindsetforest_tracker.auth import Tokens
from test_screenshot_capture import make_app, DataHttp, FakeResponse


def test_receipt_links():
    assert archive_url("https://example.org/app/?old=1", "abc") == "https://example.org/app/?note=abc"
    assert archive_url("https://example.org/app/").endswith("/?open=archive")
    assert not archive_url("javascript:alert(1)")
    assert shortcut("ctrl+shift+f9") == "Ctrl + Shift + F9"


def test_inbox_shortcut_and_missing_selection():
    app = Mock()
    app.config = SimpleNamespace(inbox_hotkey="alt+shift+n")
    app.palette.active = False
    app.palette.selection_lock.locked.return_value = False
    TrackerApp._register_inbox(app)
    assert app._hotkey_factory.call_args.args == ("alt+shift+n", app.open_palette)
    with patch("mindsetforest_tracker.main.foreground_title", return_value="Doc"), \
         patch("mindsetforest_tracker.main.read_selection", return_value=None):
        TrackerApp.capture_selection(app)
    app.save_capture.assert_not_called()
    assert app.palette.post.call_args.args[0] == "show"


def test_private_upload_reused_only_for_retry(tmp_path):
    app = make_app(tmp_path)
    try:
        app.auth.tokens = Tokens("acc", "ref", "user-1", 9e12, "a@b.c")
        image = Image.new("RGB", (20, 20), "white")
        app.archive.http = DataHttp(FakeResponse(200, {}), FakeResponse(403, text="denied"),
                                    FakeResponse(201, [{"id": None, "title": "Screenshot"}]))
        assert not app.save_screenshot(image, "").ok
        assert app.save_screenshot(image, "").ok
        calls = app.archive.http.calls
        assert len(calls) == 3
        assert "/archive-library-private/user-1/" in calls[0][0]
        assert calls[1][2]["content"] == calls[2][2]["content"]
        assert not hasattr(image, "_mf_upload")
    finally:
        app.store.close()


# -- the history pane, "Z archiwum" and "masz już" -------------------------------------------

def _local(day, clock="12:00"):
    from datetime import datetime
    return datetime.fromisoformat(f"{day}T{clock}:00").astimezone().isoformat()


def test_history_lines_oldest_to_newest_with_polish_days():
    from datetime import date, datetime
    from mindsetforest_tracker.quick_panel import day_label, history_lines

    today = date(2026, 12, 19)
    assert day_label(today, today) == "Dziś"
    assert day_label(date(2026, 12, 18), today) == "Wczoraj"
    assert day_label(date(2026, 12, 14), today) == "14 gru"
    assert day_label(date(2025, 3, 2), today) == "2 mar 2025"
    blocks = [  # newest first, as the server sends them
        {"id": "c", "title": "Shot", "content": "[private-screenshot] shot-1.webp\n\nSource: Bank secret page",
         "created_at": _local("2026-12-19", "09:05")},
        {"id": "b", "title": "", "content": "\n  First line\nmore\n\nSource: Docs",
         "created_at": _local("2026-12-18", "21:03")},
        {"id": "a", "title": "Pic", "content": "[image] https://x/y.png", "created_at": _local("2026-12-14", "08:00")},
        {"id": "z", "title": "Broken", "created_at": "not a date"},
    ]
    pending = [{"title": "Fresh", "marker": "", "at": datetime.fromisoformat("2026-12-19T09:30:00").astimezone()}]
    lines = history_lines(blocks, today, keywords=["SECRET"], pending=pending)
    assert lines == [
        ("sep", "14 gru"), ("row", "08:00", "Pic", "[obraz]", "", "a", False),
        ("sep", "Wczoraj"), ("row", "21:03", "First line", "", "Docs", "b", False),
        ("sep", "Dziś"), ("row", "09:05", "Shot", "[zrzut]", "", "c", False),  # private source hidden
        ("row", "09:30", "Fresh…", "", "", "", True),
    ]
    assert history_lines([], today) == []


def test_related_receipt_only_above_the_threshold(tmp_path):
    from mindsetforest_tracker import main as main_mod

    app = make_app(tmp_path)
    try:
        app.archive.embed = Mock()
        app.palette.post = Mock()
        app._receipt_visible = lambda: True
        app.archive.related = Mock(return_value=[{"id": "old", "similarity": 0.62, "title": "Stara notatka"}])
        app._index("new", app.clock())
        app.archive.embed.assert_called_once_with("new")
        app.archive.related.assert_called_once_with("new", 3)
        assert app.palette.post.call_args.args == ("related", "Stara notatka", archive_url(app.dashboard_url, "old"))
        app.palette.post.reset_mock()
        app.archive.related.return_value = [{"id": "old", "similarity": 0.44, "title": "Stara notatka"}]
        app._index("new", app.clock())
        app.archive.related.return_value = []
        app._index("new", app.clock())
        app.archive.related.return_value = [{"id": "old", "similarity": 0.9, "title": "Stara"}]
        app._index("new", app.clock() - main_mod.RELATED_WINDOW_SECONDS - 1)  # too late: no second popup
        app._receipt_visible = lambda: False
        app._index("new", app.clock())
        app.palette.post.assert_not_called()
    finally:
        app.store.close()


def test_a_reel_skips_the_related_lookup(tmp_path, monkeypatch):
    import threading

    app = make_app(tmp_path)
    try:
        app.auth.tokens = Tokens("acc", "ref", "user-1", 9e12, "a@b.c")
        app.archive.http = DataHttp(FakeResponse(201, [{"id": "r1", "title": "Reel"}]))
        index = Mock()
        monkeypatch.setattr(app, "_index", index)

        class Inline:
            def __init__(self, target=None, args=(), **kw):
                self.target, self.args = target, args

            def start(self):
                self.target(*self.args)

        monkeypatch.setattr(threading, "Thread", Inline)
        result = app.save_capture("https://www.instagram.com/reel/Abc/", "Instagram")
        assert result.ok and result.transcript and result.block_id == "r1"
        index.assert_not_called()
        app.save_capture("plain words", "Doc")
        assert index.call_args.args[0] == "r1"
    finally:
        app.store.close()


def test_archive_echo_is_asked_once_a_day_and_dismissed_until_tomorrow(tmp_path):
    from datetime import date

    app = make_app(tmp_path)
    try:
        today = date(2026, 12, 19)
        assert app.archive_echo(today) is None  # signed out: nothing asked
        app.auth.tokens = Tokens("acc", "ref", "user-1", 9e12, "a@b.c")
        app.store.set_kv("echo:2026-12-18", "null")
        app.archive.echo = Mock(return_value={"id": "e1", "title": "", "content": "Rok temu\nmore",
                                              "created_at": "x", "reason": "rok temu"})
        item = app.archive_echo(today)
        assert item == {"id": "e1", "title": "Rok temu", "reason": "rok temu"}
        assert app.archive_echo(today) == item and app.archive.echo.call_count == 1  # kv, not the server
        assert app.store.get_kv("echo:2026-12-18") is None  # only today's answer is kept
        app.archive.review = Mock(return_value=True)
        app.dismiss_echo("e1", 2, today)
        app.archive.review.assert_called_once_with("e1", 2)
        assert app.archive_echo(today) is None and app.archive.echo.call_count == 1
        app.archive.echo = Mock(side_effect=RuntimeError("offline"))
        assert app.archive_echo(date(2026, 12, 20)) is None
        assert app.store.get_kv("echo:2026-12-20") is None  # a failure is not remembered: ask again later
    finally:
        app.store.close()


def test_recent_archive_needs_a_login(tmp_path):
    app = make_app(tmp_path)
    try:
        assert app.recent_archive() is None
        app.auth.tokens = Tokens("acc", "ref", "user-1", 9e12, "a@b.c")
        app.archive.recent = Mock(return_value=[{"id": "a"}])
        assert app.recent_archive() == [{"id": "a"}]
        app.archive.recent.assert_called_once_with(50)
    finally:
        app.store.close()


def test_archive_echo_of_one_account_is_not_shown_to_the_next(tmp_path):
    from datetime import date

    app = make_app(tmp_path)
    try:
        today = date(2026, 12, 19)
        app.auth.tokens = Tokens("acc", "ref", "user-1", 9e12, "a@b.c")
        app.archive.echo = Mock(return_value={"id": "e1", "title": "Konto A", "created_at": "x", "reason": "rok temu"})
        assert app.archive_echo(today)["title"] == "Konto A"
        app.auth.tokens = Tokens("acc", "ref", "user-2", 9e12, "b@b.c")
        app.archive.echo = Mock(return_value=None)
        assert app.archive_echo(today) is None and app.archive.echo.call_count == 1  # asked again, not read from kv
        app.store.set_kv("echo:2026-12-19", '{"id": "e1", "title": "old format"}')
        assert app.archive_echo(today) is None and app.archive.echo.call_count == 2
    finally:
        app.store.close()


class _NoTkPalette:
    """A Palette whose Tk side is stubbed: _history / _load_side logic only."""

    @staticmethod
    def make(app):
        from mindsetforest_tracker.quick_panel import Palette

        palette = Palette(app)
        palette._render_history = Mock()
        palette._echo = Mock()
        return palette


def test_history_fetched_before_a_save_keeps_the_saved_row_and_stays_stale():
    from mindsetforest_tracker.quick_panel import Palette

    app = SimpleNamespace(needs_login=lambda: False, auth=SimpleNamespace(user_id="user-1"))
    palette = _NoTkPalette.make(app)
    palette.history_user = "user-1"
    gen = palette.history_gen
    palette.history_blocks = [{"id": "new", "title": "Fresh", "content": "", "created_at": _local("2026-12-19", "10:00")}]
    palette.history_stale()  # the save while the fetch was on its way
    server = [{"id": "old", "title": "Old", "content": "", "created_at": _local("2026-12-19", "09:00")}]
    Palette._history(palette, server, "", gen, "user-1")
    assert [b["id"] for b in palette.history_blocks] == ["new", "old"]
    assert palette.history_at == 0.0  # the next opening asks again
    Palette._history(palette, server, "", palette.history_gen, "user-1")
    assert [b["id"] for b in palette.history_blocks] == ["old"] and palette.history_at > 0


def test_history_of_another_account_is_dropped(monkeypatch):
    import threading

    from mindsetforest_tracker.quick_panel import Palette

    app = SimpleNamespace(needs_login=lambda: False, auth=SimpleNamespace(user_id="user-2"),
                          recent_archive=Mock(return_value=[]), archive_echo=Mock(return_value=None))
    palette = _NoTkPalette.make(app)
    palette.post = Mock()
    palette.history_user = "user-1"
    palette.history_blocks = [{"id": "a", "title": "Konto A", "created_at": _local("2026-12-19")}]
    import time as _time
    palette.history_at = _time.time()  # still "fresh"

    class Inline:
        def __init__(self, target=None, **kw):
            self.target = target

        def start(self):
            self.target()

    monkeypatch.setattr(threading, "Thread", Inline)
    palette._load_side()
    assert palette.history_blocks is None and palette.history_user == "user-2"
    app.recent_archive.assert_called_once()
    assert palette.post.call_args_list[0].args[0] == "history"
    # An answer for the previous account that arrives late is ignored.
    Palette._history(palette, [{"id": "a"}], "", palette.history_gen, "user-1")
    assert palette.history_blocks is None
