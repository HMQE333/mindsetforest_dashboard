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
