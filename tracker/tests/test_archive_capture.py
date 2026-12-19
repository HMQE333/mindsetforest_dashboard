import json

import pytest
import requests

from mindsetforest_tracker.archive_capture import (
    ArchiveClient, build_block, clean_source, needs_release_mask, parse_hotkey, social_video_url,
)
from mindsetforest_tracker.auth import AuthRequired, SupabaseAuth, Tokens
from mindsetforest_tracker.config import load_config
from mindsetforest_tracker.main import build_app
from mindsetforest_tracker.sync import SyncError, SyncRejected

URL = "https://proj.supabase.co"


class FakeResponse:
    def __init__(self, status_code, body=None, text=""):
        self.status_code = status_code
        self._body = body
        self.text = text or (json.dumps(body) if body is not None else "")

    def json(self):
        return self._body


class FakeHttp:
    def __init__(self, *responses):
        self.responses = list(responses)
        self.calls = []

    def post(self, url, headers=None, json=None, timeout=None):
        self.calls.append((url, headers, json))
        item = self.responses.pop(0) if len(self.responses) > 1 else self.responses[0]
        if isinstance(item, Exception):
            raise item
        return item


def make_auth(tmp_path, http):
    auth = SupabaseAuth(URL, "anon", tmp_path / "session.bin", http=http, clock=lambda: 1000.0)
    auth.tokens = Tokens("acc", "ref", "user-1", 1000.0 + 3600, "a@b.c")
    return auth


def test_parse_hotkey():
    assert parse_hotkey("alt+shift+s") == (0x1 | 0x4, ord("S"))
    assert parse_hotkey("Ctrl + Shift + F9") == (0x2 | 0x4, 0x78)
    assert parse_hotkey("win+1") == (0x8, ord("1"))
    for bad in ("s", "alt+shift", "alt+s+d", "alt+enter", "alt+ś"):
        with pytest.raises(ValueError):
            parse_hotkey(bad)


def test_clean_source_drops_the_browser_name():
    assert clean_source("Deep work - Cal Newport - Google Chrome") == "Deep work - Cal Newport"
    assert clean_source("Article - Personal - Microsoft\u200b Edge") == "Article - Personal"
    assert clean_source("Some page — Mozilla Firefox") == "Some page"
    assert clean_source("notes.pdf - Adobe Acrobat Reader") == "notes.pdf - Adobe Acrobat Reader"
    assert clean_source("") == ""


def test_build_block():
    row = build_block("  First line of a long quote\r\nsecond line  ", "Deep work", "user-1")
    assert row == {
        "user_id": "user-1",
        "title": "First line of a long quote second line",
        "content": "First line of a long quote\nsecond line\n\nSource: Deep work",
        "tags": ["quick-capture"],
        "pillars": [],
    }
    assert len(build_block("x" * 500, "", "u")["title"]) == 60
    assert build_block("x", "", "u")["content"] == "x"
    assert build_block("   \n ", "src", "u") is None


def test_save_posts_the_note(tmp_path):
    http = FakeHttp(FakeResponse(201, [{"id": "b1", "title": "Hello"}]))
    client = ArchiveClient(URL, "anon", make_auth(tmp_path, http), http=http)
    assert client.save("Hello", "Page") == {"id": "b1", "title": "Hello"}
    url, headers, body = http.calls[0]
    assert url == f"{URL}/rest/v1/archive_blocks?select=id,title"
    assert headers["Authorization"] == "Bearer acc" and headers["Prefer"] == "return=representation"
    assert body["user_id"] == "user-1" and body["content"] == "Hello\n\nSource: Page"


def test_save_refreshes_once_on_401(tmp_path):
    http = FakeHttp(FakeResponse(401, text="jwt expired"), FakeResponse(201, [{"id": "b1", "title": "x"}]))
    auth = make_auth(tmp_path, http)
    refreshed = []
    auth.refresh = lambda: refreshed.append(1)
    assert ArchiveClient(URL, "anon", auth, http=http).save("x")["id"] == "b1"
    assert refreshed == [1]


def test_save_errors(tmp_path):
    offline = FakeHttp(requests.ConnectionError("offline"))
    with pytest.raises(SyncError):
        ArchiveClient(URL, "anon", make_auth(tmp_path, offline), http=offline).save("x")
    rejected = FakeHttp(FakeResponse(400, text="bad"))
    with pytest.raises(SyncRejected):
        ArchiveClient(URL, "anon", make_auth(tmp_path, rejected), http=rejected).save("x")
    twice = FakeHttp(FakeResponse(401, text="no"))
    auth = make_auth(tmp_path, twice)
    auth.refresh = lambda: None
    with pytest.raises(AuthRequired):
        ArchiveClient(URL, "anon", auth, http=twice).save("x")


def test_save_text_messages(tmp_path):
    cfg_path = tmp_path / "config.json"
    cfg_path.write_text(json.dumps({"supabase_url": URL, "supabase_anon_key": "anon", "private_keywords": ["secret"]}))
    config = load_config(cfg_path)
    assert config.capture_hotkey == "alt+shift+s"
    app = build_app(config, tmp_path)
    assert app.save_text("hello", "Page - Google Chrome").startswith("Sign in")
    http = FakeHttp(FakeResponse(201, [{"id": None, "title": "hello"}]))
    app.auth.tokens = Tokens("acc", "ref", "user-1", 9e12, "a@b.c")
    app.archive.http = http
    assert app.save_text("", "x").startswith("Nothing selected")
    assert app.save_text("hello", "Page - Google Chrome") == "Saved to Archive: hello"
    assert http.calls[-1][2]["content"] == "hello\n\nSource: Page"
    app.save_text("hello", "my secret plan - Google Chrome")
    assert http.calls[-1][2]["content"] == "hello"  # a private window leaves no source
    app.archive.http = FakeHttp(requests.ConnectionError("offline"))
    assert "clipboard" in app.save_text("hello", "Page")
    assert app.capture_hint() == "Save selection to Archive: Alt+Shift+S"
    app.store.close()


class GetHttp:
    """Answers GETs with one response."""

    def __init__(self, response):
        self.response = response
        self.urls = []

    def get(self, url, headers=None, timeout=None):
        self.urls.append(url)
        if isinstance(self.response, Exception):
            raise self.response
        return self.response


def test_capture_hotkey_from_the_dashboard(tmp_path):
    from mindsetforest_tracker.sync import SyncClient

    def client(body, status=200):
        http = GetHttp(FakeResponse(status, body))
        return SyncClient(URL, "anon", make_auth(tmp_path, http), http=http), http

    c, http = client([{"preferences": {"hotkeys": {"trackerCapture": " Ctrl+Shift+F9 "}}}])
    assert c.capture_hotkey() == "ctrl+shift+f9"
    assert http.urls == [f"{URL}/rest/v1/user_onboarding?select=preferences"]
    assert client([{"preferences": {"hotkeys": {"trackerCapture": ""}}}])[0].capture_hotkey() == ""
    assert client([{"preferences": {"hotkeys": {"quickCapture": "alt+q"}}}])[0].capture_hotkey() is None
    assert client([{"preferences": None}])[0].capture_hotkey() is None
    assert client([])[0].capture_hotkey() is None
    with pytest.raises(SyncError):
        client({"message": "boom"}, status=500)[0].capture_hotkey()


class FakeListener:
    def __init__(self, spec, on_press, on_fail=None):
        self.spec = spec
        self.started = self.stopped = False

    def start(self):
        self.started = True

    def stop(self):
        self.stopped = True


def test_hotkey_follows_the_dashboard(tmp_path):
    cfg_path = tmp_path / "config.json"
    cfg_path.write_text(json.dumps({"supabase_url": URL, "supabase_anon_key": "anon", "capture_hotkey": "alt+shift+s"}))
    app = build_app(load_config(cfg_path), tmp_path)
    made = []
    app._hotkey_factory = lambda spec, on_press, on_fail=None: made.append(FakeListener(spec, on_press, on_fail)) or made[-1]

    app.apply_capture_hotkey(app.config.capture_hotkey)  # what start() does
    assert [l.spec for l in made] == ["alt+shift+s"] and made[0].started
    app.on_capture_hotkey(None)  # not set in the dashboard: config.json's stays, nothing restarts
    assert len(made) == 1
    app.on_capture_hotkey("ctrl+shift+f9")
    assert made[0].stopped and made[1].spec == "ctrl+shift+f9" and made[1].started
    assert app.capture_hint() == "Save selection to Archive: Ctrl+Shift+F9"
    app.on_capture_hotkey("")  # turned off in the dashboard
    assert made[1].stopped and len(made) == 2 and app.capture_hint() is None
    app.store.close()


def test_sync_pulls_the_hotkey(tmp_path):
    from mindsetforest_tracker.store import Store
    from mindsetforest_tracker.sync import SyncClient, SyncWorker

    class Http(GetHttp):
        def get(self, url, headers=None, timeout=None):
            self.urls.append(url)
            if "user_onboarding" in url:
                return FakeResponse(200, [{"preferences": {"hotkeys": {"trackerCapture": "alt+shift+x"}}}])
            return FakeResponse(200, [])

    http = Http(None)
    worker = SyncWorker(Store(), SyncClient(URL, "anon", make_auth(tmp_path, http), http=http), clock=lambda: 5000.0)
    got = []
    worker.on_capture_hotkey = got.append
    worker.sync_once()
    assert got == ["alt+shift+x"]


def test_social_video_url_matches_the_web_app():
    found = {
        "see https://www.instagram.com/reel/C9xYz_1-ab/?igsh=abc": "https://www.instagram.com/reel/C9xYz_1-ab/?igsh=abc",
        "https://instagram.com/p/AbC123/.": "https://instagram.com/p/AbC123/",
        "(https://vm.tiktok.com/ZMabc123/)": "https://vm.tiktok.com/ZMabc123/",
        "https://www.tiktok.com/@user/video/7300000000000000000": "https://www.tiktok.com/@user/video/7300000000000000000",
        "https://x.com/someone/status/1790000000000000000!": "https://x.com/someone/status/1790000000000000000",
        "https://twitter.com/a_b/status/123?s=20": "https://twitter.com/a_b/status/123?s=20",
        "https://m.facebook.com/reel/123456789": "https://m.facebook.com/reel/123456789",
        "https://www.facebook.com/watch/?v=123": "https://www.facebook.com/watch/?v=123",
        "https://fb.watch/abcDEF/": "https://fb.watch/abcDEF/",
        "Shorts: https://youtube.com/shorts/dQw4w9WgXcQ?feature=share,": "https://youtube.com/shorts/dQw4w9WgXcQ?feature=share",
    }
    for text, url in found.items():
        assert social_video_url(text) == url, text
    for text in ("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://instagram.com/someone",
                 "https://x.com/someone", "https://example.com/reel/1", "", "no link here"):
        assert social_video_url(text) is None, text


def test_transcribe_calls_social_transcript(tmp_path):
    http = FakeHttp(FakeResponse(200, {"status": "started"}))
    client = ArchiveClient(URL, "anon", make_auth(tmp_path, http), http=http)
    assert client.transcribe("https://x.com/a/status/1", "b1") is True
    url, headers, body = http.calls[0]
    assert url == f"{URL}/functions/v1/social-transcript"
    assert headers["Authorization"] == "Bearer acc" and headers["Content-Type"] == "application/json"
    assert body == {"url": "https://x.com/a/status/1", "blockId": "b1"}
    failing = FakeHttp(requests.ConnectionError("offline"))
    assert ArchiveClient(URL, "anon", make_auth(tmp_path, failing), http=failing).transcribe("u", "b1") is False


def _signed_in_app(tmp_path, monkeypatch):
    import threading

    cfg_path = tmp_path / "config.json"
    cfg_path.write_text(json.dumps({"supabase_url": URL, "supabase_anon_key": "anon"}))
    app = build_app(load_config(cfg_path), tmp_path)
    app.auth.tokens = Tokens("acc", "ref", "user-1", 9e12, "a@b.c")

    class Inline:  # run the background calls at once so the test can see them
        def __init__(self, target, args=(), **_kw):
            self.target, self.args = target, args

        def start(self):
            self.target(*self.args)

    monkeypatch.setattr(threading, "Thread", Inline)
    return app


def test_a_reel_link_goes_to_social_transcript_not_embed(tmp_path, monkeypatch):
    app = _signed_in_app(tmp_path, monkeypatch)
    http = FakeHttp(FakeResponse(201, [{"id": "b9", "title": "Watch"}]))
    app.archive.http = http
    result = app.save_capture("Watch https://www.instagram.com/reel/XyZ123/ later", "Instagram - Google Chrome")
    assert result.ok and result.transcript and result.message == "Zapisano — transkrypt w drodze"
    assert [c[0].rsplit("/", 1)[-1] for c in http.calls] == ["archive_blocks?select=id,title", "social-transcript"]
    assert http.calls[1][2] == {"url": "https://www.instagram.com/reel/XyZ123/", "blockId": "b9"}
    assert app.archive_line().startswith("Ostatni zapis do Archive: Watch (")
    app.store.close()


def test_plain_text_is_embedded(tmp_path, monkeypatch):
    app = _signed_in_app(tmp_path, monkeypatch)
    http = FakeHttp(FakeResponse(201, [{"id": "b1", "title": "Plain"}]))
    app.archive.http = http
    result = app.save_capture("Plain https://example.com", "Page")
    assert result.ok and not result.transcript and result.message == "Saved to Archive: Plain"
    assert http.calls[1][0].endswith("/functions/v1/ai-embed-block")
    assert http.calls[1][2] == {"action": "embed", "blockId": "b1"}
    app.store.close()


def test_confirm_capture_toasts_then_falls_back_to_the_balloon(tmp_path, monkeypatch):
    from mindsetforest_tracker import main as main_mod
    from mindsetforest_tracker.main import CaptureResult

    app = _signed_in_app(tmp_path, monkeypatch)
    toasts, balloons, beeps, flashes = [], [], [], []
    monkeypatch.setattr(main_mod.notify, "beep", lambda ok=True: beeps.append(ok))
    monkeypatch.setattr(main_mod.tray, "flash", lambda icon, paused: flashes.append(icon))
    monkeypatch.setattr(main_mod.tray, "notify", lambda icon, msg: balloons.append(msg))
    monkeypatch.setattr(main_mod.notify, "toast", lambda t, m, open_url=None: toasts.append((t, m, open_url)) or True)
    app.confirm_capture(CaptureResult("Saved to Archive: Hi", ok=True, title="Hi"))
    assert toasts == [("Zapisano w Archive", "Hi", app.dashboard_url)] and beeps == [] and len(flashes) == 1  # silent by default
    monkeypatch.setattr(main_mod.notify, "toast", lambda *a, **k: False)  # no winotify: the old balloon
    app.confirm_capture(CaptureResult("Couldn't save (no connection?). The text is still on your clipboard."))
    assert balloons == ["Couldn't save (no connection?). The text is still on your clipboard."] and beeps == []
    assert len(flashes) == 1  # no flash for a failure
    app.store.close()


def test_save_sound_is_opt_in_and_receipt_replaces_the_toast(tmp_path, monkeypatch):
    from mindsetforest_tracker import main as main_mod
    from mindsetforest_tracker.main import CaptureResult

    app = _signed_in_app(tmp_path, monkeypatch)
    toasts, beeps = [], []
    monkeypatch.setattr(main_mod.notify, "beep", lambda ok=True: beeps.append(ok))
    monkeypatch.setattr(main_mod.tray, "flash", lambda icon, paused: None)
    monkeypatch.setattr(main_mod.tray, "notify", lambda icon, msg: None)
    monkeypatch.setattr(main_mod.notify, "toast", lambda t, m, open_url=None: toasts.append(t) or True)
    monkeypatch.setattr(main_mod, "save_config", lambda cfg: None)
    assert app.save_sound_enabled() is False
    app.toggle_save_sound()
    assert app.save_sound_enabled() is True
    app.confirm_capture(CaptureResult("ok", ok=True, title="Hi"))
    assert beeps == [True]
    # With the on-screen receipt available, a plain save shows no extra Windows notification...
    monkeypatch.setattr(app, "_receipt_visible", lambda: True)
    toasts.clear()
    app.confirm_capture(CaptureResult("ok", ok=True, title="Hi"))
    assert toasts == []
    # ...but a failure still does.
    app.confirm_capture(CaptureResult("Couldn't save"))
    assert toasts == ["Nie zapisano w Archive"]
    app.store.close()


def test_alt_and_win_hotkeys_get_a_release_mask():
    assert needs_release_mask(parse_hotkey("alt+shift+s")[0])
    assert needs_release_mask(parse_hotkey("win+shift+s")[0])
    assert not needs_release_mask(parse_hotkey("ctrl+shift+s")[0])


# -- the Alt mask: order and the rollback switch -------------------------------------------

class FakeUser32:
    """Records keybd_event and plays one WM_HOTKEY through the listener's message loop."""

    def __init__(self, events):
        self.events = events
        self.messages = [0x0312]
        self.seq = 1

    def keybd_event(self, vk, scan, flags, extra):
        self.events.append(("key", vk, flags))
        if vk == 0x43 and flags == 0:  # Ctrl+C: the clipboard changes
            self.seq += 1

    def PeekMessageW(self, *a):
        return 0

    def RegisterHotKey(self, *a):
        return 1

    def UnregisterHotKey(self, *a):
        return 1

    def GetMessageW(self, pmsg, *a):
        if not self.messages:
            return 0
        pmsg._obj.message = self.messages.pop(0)
        return 1

    def GetAsyncKeyState(self, vk):
        return 0

    def GetClipboardSequenceNumber(self):
        return self.seq


def _fake_windows(monkeypatch, events):
    import ctypes
    import sys
    import types

    user32 = FakeUser32(events)
    kernel32 = types.SimpleNamespace(GetCurrentThreadId=lambda: 7)
    monkeypatch.setattr(ctypes, "windll", types.SimpleNamespace(user32=user32, kernel32=kernel32), raising=False)
    clip = types.ModuleType("win32clipboard")
    clip.OpenClipboard = lambda: None
    clip.CloseClipboard = lambda: None
    clip.IsClipboardFormatAvailable = lambda fmt: True
    clip.GetClipboardData = lambda fmt: (events.append(("clipboard",)), "copied")[1]
    monkeypatch.setitem(sys.modules, "win32clipboard", clip)
    return user32


@pytest.fixture
def mask_on():
    from mindsetforest_tracker import archive_capture as ac

    ac.set_release_mask(True)
    yield ac
    ac.set_release_mask(True)


def test_the_mask_key_goes_out_before_on_press_and_before_ctrl_c(monkeypatch, mask_on):
    import threading

    ac = mask_on
    events = []
    _fake_windows(monkeypatch, events)
    pressed = threading.Event()

    def on_press():
        events.append(("press",))
        events.append(("text", ac.read_selection(timeout=0.2)))
        pressed.set()

    ac.HotkeyListener("alt+shift+s", on_press).run()
    assert pressed.wait(2)
    mask = [("key", ac.VK_MASK, 0), ("key", ac.VK_MASK, ac.KEYEVENTF_KEYUP)]
    ctrl_c = [("key", ac.VK_CONTROL, 0), ("key", ac.VK_C, 0), ("key", ac.VK_C, ac.KEYEVENTF_KEYUP),
              ("key", ac.VK_CONTROL, ac.KEYEVENTF_KEYUP)]
    # On WM_HOTKEY, synchronously, before the press handler's thread; then again at the top of
    # read_selection, before the Ctrl+C sequence.
    assert events == [*mask, ("press",), *mask, *ctrl_c, ("clipboard",), ("text", "copied")]


def test_mask_alt_off_sends_no_mask_key(monkeypatch, mask_on):
    import threading

    ac = mask_on
    events = []
    _fake_windows(monkeypatch, events)
    ac.set_release_mask(False)
    done = threading.Event()
    ac.HotkeyListener("alt+shift+s", lambda: (ac.read_selection(timeout=0.2), done.set())).run()
    assert done.wait(2)
    assert all(e[1] != ac.VK_MASK for e in events if e[0] == "key")
    assert ("key", ac.VK_C, 0) in events


def test_a_ctrl_hotkey_masks_only_in_read_selection(monkeypatch, mask_on):
    import threading

    ac = mask_on
    events = []
    _fake_windows(monkeypatch, events)
    done = threading.Event()
    ac.HotkeyListener("ctrl+shift+s", lambda: (events.append(("press",)), done.set())).run()
    assert done.wait(2)
    assert events == [("press",)]


def test_mask_alt_and_save_sound_are_flags(tmp_path, mask_on):
    path = tmp_path / "config.json"
    path.write_text(json.dumps({"supabase_url": URL}))
    cfg = load_config(path)
    assert cfg.mask_alt is True and cfg.save_sound is False
    path.write_text(json.dumps({"supabase_url": URL, "mask_alt": "off", "save_sound": "yes"}))
    cfg = load_config(path)
    assert cfg.mask_alt is False and cfg.save_sound is True
    path.write_text(json.dumps({"supabase_url": URL, "mask_alt": "maybe", "save_sound": None}))
    cfg = load_config(path)
    assert cfg.mask_alt is True and cfg.save_sound is False
    path.write_text(json.dumps({"supabase_url": URL, "mask_alt": 0}))
    app = build_app(load_config(path), tmp_path)
    assert mask_on.release_mask_enabled() is False  # the app hands config.json's switch to the listener
    app.store.close()


# -- the read side: recent, related, review, echo -------------------------------------------

class ReadHttp(FakeHttp):
    """FakeHttp with GET; ``routes`` maps a URL fragment to a queue of responses."""

    def __init__(self, routes):
        super().__init__(FakeResponse(500, text="no route"))
        self.routes = {k: list(v) for k, v in routes.items()}

    def _answer(self, url):
        for fragment, answers in self.routes.items():
            if fragment in url:
                item = answers.pop(0) if len(answers) > 1 else answers[0]
                if isinstance(item, Exception):
                    raise item
                return item
        return FakeResponse(500, text="no route")

    def get(self, url, headers=None, params=None, timeout=None):
        self.calls.append(("GET", url, params))
        return self._answer(url)

    def post(self, url, headers=None, json=None, timeout=None):
        self.calls.append(("POST", url, json))
        return self._answer(url)


def _client(tmp_path, routes):
    http = ReadHttp(routes)
    auth = make_auth(tmp_path, http)
    return ArchiveClient(URL, "anon", auth, http=http), http


def test_recent_reads_the_newest_fifty(tmp_path):
    rows = [{"id": "b2", "title": "B", "content": "x", "created_at": "2026-12-19T10:00:00+00:00", "tags": []},
            {"title": "no id"}]
    client, http = _client(tmp_path, {"/rest/v1/archive_blocks": [FakeResponse(200, rows)]})
    assert client.recent() == rows[:1]
    method, url, params = http.calls[0]
    assert method == "GET" and url == f"{URL}/rest/v1/archive_blocks"
    assert params == {"select": "id,title,content,created_at,tags", "order": "created_at.desc", "limit": "50"}


def test_recent_refreshes_once_on_401_and_raises_offline(tmp_path):
    client, http = _client(tmp_path, {"/rest/v1/archive_blocks": [FakeResponse(401, text="jwt expired"), FakeResponse(200, [])]})
    refreshed = []
    client.auth.refresh = lambda: refreshed.append(1)
    assert client.recent() == [] and refreshed == [1]
    client, http = _client(tmp_path, {"/rest/v1/archive_blocks": [requests.ConnectionError("offline")]})
    with pytest.raises(SyncError):
        client.recent()


def test_related_is_quiet_when_the_rpc_is_missing(tmp_path):
    for answer in (FakeResponse(404, {"code": "PGRST202"}, text='{"code":"PGRST202","message":"Could not find"}'),
                   FakeResponse(400, text='{"code":"PGRST202"}'),
                   FakeResponse(500, text="boom"),
                   requests.ConnectionError("offline")):
        client, http = _client(tmp_path, {"/rpc/related_archive_blocks": [answer]})
        assert client.related("b1") == []
    assert ArchiveClient(URL, "anon", make_auth(tmp_path, FakeHttp(FakeResponse(200, [])))).related("") == []


def test_related_returns_titled_hits_best_first(tmp_path):
    client, http = _client(tmp_path, {
        "/rpc/related_archive_blocks": [FakeResponse(200, [
            {"id": "b3", "similarity": 0.4}, {"id": "b2", "similarity": 0.8}, {"id": "b1", "similarity": 1.0},
            {"id": "b4", "similarity": "x"}, {"id": "b5", "similarity": 0.5}])],
        "/rest/v1/archive_blocks": [FakeResponse(200, [{"id": "b2", "title": "Two"}, {"id": "b3", "title": "Three"},
                                                       {"id": "b5", "title": " "}])],
    })
    assert client.related("b1", 3) == [{"id": "b2", "similarity": 0.8, "title": "Two"},
                                       {"id": "b3", "similarity": 0.4, "title": "Three"}]
    assert http.calls[0][2] == {"p_block": "b1", "p_k": 3}
    assert http.calls[1][2]["id"] == "in.(b2,b5,b3)"


def test_review_inserts_a_block_review(tmp_path):
    client, http = _client(tmp_path, {"/rest/v1/block_reviews": [FakeResponse(201)]})
    assert client.review("b1", 2) is True
    assert http.calls[0] == ("POST", f"{URL}/rest/v1/block_reviews", {"user_id": "user-1", "block_id": "b1", "rating": 2})
    client, http = _client(tmp_path, {"/rest/v1/block_reviews": [FakeResponse(403, text="rls")]})
    assert client.review("b1", 3) is False


def test_echo_days_and_reasons():
    from datetime import date, timezone

    from mindsetforest_tracker.archive_capture import echo_reason, echo_windows, months_before

    assert months_before(date(2026, 3, 31), 1) == date(2026, 2, 28)
    assert months_before(date(2024, 3, 31), 1) == date(2024, 2, 29)
    assert months_before(date(2026, 1, 15), 3) == date(2025, 10, 15)
    assert months_before(date(2026, 12, 19), 24) == date(2024, 12, 19)
    windows = echo_windows(date(2026, 12, 19), timezone.utc)
    assert windows[0] == ("rok temu", "2025-12-19T00:00:00Z", "2025-12-20T00:00:00Z")
    assert [w[0] for w in windows] == ["rok temu", "2 lata temu", "miesiąc temu", "3 mies. temu", "6 mies. temu"]
    noon = "T12:00:00"  # local noon is the same local day in any zone
    from datetime import datetime
    local = lambda d: datetime.fromisoformat(d + noon).astimezone().isoformat()
    assert echo_reason(local("2025-12-19"), date(2026, 12, 19)) == "rok temu"
    assert echo_reason(local("2026-09-19"), date(2026, 12, 19)) == "3 mies. temu"
    assert echo_reason(local("2026-12-18"), date(2026, 12, 19)) is None
    assert echo_reason("nonsense", date(2026, 12, 19)) is None


def test_echo_asks_for_one_note_from_those_days(tmp_path):
    from datetime import date, datetime

    created = datetime(2025, 12, 19, 12, 0).astimezone().isoformat()
    client, http = _client(tmp_path, {"/rest/v1/archive_blocks": [FakeResponse(200, [
        {"id": "e1", "title": "Old", "content": "c", "created_at": created}])]})
    item = client.echo(date(2026, 12, 19))
    assert item["id"] == "e1" and item["reason"] == "rok temu"
    params = http.calls[0][2]
    assert params["limit"] == "1" and params["or"].startswith("(and(created_at.gte.") and params["or"].count("and(") == 5
    client, http = _client(tmp_path, {"/rest/v1/archive_blocks": [FakeResponse(200, [])]})
    assert client.echo(date(2026, 12, 19)) is None
