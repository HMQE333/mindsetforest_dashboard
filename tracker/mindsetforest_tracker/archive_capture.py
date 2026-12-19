"""Save the text selected in any app to the Archive with a hotkey.

Select text anywhere (Chrome, a PDF, Word, a chat) and press the hotkey
(``capture_hotkey`` in config.json, default Alt+Shift+S). The tracker copies
the selection the way Ctrl+C does and saves it as an Archive note
(``archive_blocks``) under the signed-in account, tagged ``quick-capture``,
with the window title as its source. A toast says what happened (notify.py).

A link to a reel or short (Instagram, TikTok, X, Facebook, YouTube Shorts) in
the text is handed to the ``social-transcript`` edge function after the save,
which fills the note with key points and the transcript, as the web app does.

The copied text stays on the clipboard, so a failed save (offline) loses
nothing: paste it into the Archive inbox later.

Ctrl+Alt combinations are avoided: on Polish and other AltGr keyboards
Ctrl+Alt+S types "ś", and a global hotkey there would swallow the letter.

Windows only (RegisterHotKey, keybd_event, the clipboard). The pure parts
(hotkey parsing, the note, the upload) import and are tested on Linux.
"""
from __future__ import annotations

import ctypes
import logging
import re
import threading
import time
from collections.abc import Callable
from typing import Any

import requests

from .auth import AuthRequired, SupabaseAuth
from .sync import SyncError, SyncRejected

log = logging.getLogger(__name__)

TABLE = "archive_blocks"
TAG = "quick-capture"
TITLE_CHARS = 60
MAX_CHARS = 200_000

MOD_ALT, MOD_CONTROL, MOD_SHIFT, MOD_WIN, MOD_NOREPEAT = 0x1, 0x2, 0x4, 0x8, 0x4000
MODIFIERS = {"alt": MOD_ALT, "ctrl": MOD_CONTROL, "control": MOD_CONTROL, "shift": MOD_SHIFT, "win": MOD_WIN}

# Browser names at the end of a window title: "Page - Google Chrome" -> "Page".
BROWSER_SUFFIX = re.compile(
    r"\s+[-–—]\s+(?:Google Chrome|Microsoft​?\s?Edge|Mozilla Firefox|Brave|Opera|Vivaldi|Chromium)\s*$"
)

# The web app's SOCIAL_VIDEO (artifacts/app/src/lib/social-video.ts), kept identical so the
# same links get a transcript on both. re.ASCII: JavaScript's \w is ASCII-only.
SOCIAL_VIDEO = re.compile(
    r"https?://(?:www\.|m\.)?(?:instagram\.com/(?:reel|reels|p|tv)/[\w-]+|(?:vm\.)?tiktok\.com/\S+"
    r"|(?:x|twitter)\.com/\w+/status/\d+|(?:facebook\.com/(?:share/[vr]/[\w-]+|\S*(?:reel|videos|watch)\S*)|fb\.watch/\S+)"
    r"|youtube\.com/shorts/[\w-]+|(?:[a-z]{2}\.)?pinterest\.[a-z.]{2,6}/pin/\d+|pin\.it/[\w-]+)\S*",
    re.IGNORECASE | re.ASCII,
)
_TRAILING_PUNCT = re.compile(r"[)\].,;!?'\"]+$")


def social_video_url(text: str) -> str | None:
    """The first reel / short link in ``text``, without trailing punctuation (``socialVideoUrl``)."""
    m = SOCIAL_VIDEO.search(text or "")
    return _TRAILING_PUNCT.sub("", m.group(0)) if m else None


def parse_hotkey(spec: str) -> tuple[int, int]:
    """``"alt+shift+s"`` -> (RegisterHotKey modifiers, virtual-key code).

    Needs at least one modifier and exactly one key: a letter, a digit or F1-F24.
    """
    parts = [p.strip().lower() for p in spec.split("+") if p.strip()]
    mods = 0
    key: str | None = None
    for p in parts:
        if p in MODIFIERS:
            mods |= MODIFIERS[p]
        elif key is None:
            key = p
        else:
            raise ValueError(f"more than one key in {spec!r}")
    if key is None or mods == 0:
        raise ValueError(f"{spec!r} needs a modifier and a key, e.g. alt+shift+s")
    if len(key) == 1 and key.isascii() and key.isalnum():
        return mods, ord(key.upper())
    m = re.fullmatch(r"f([1-9]|1\d|2[0-4])", key)
    if m:
        return mods, 0x70 + int(m.group(1)) - 1
    raise ValueError(f"unknown key {key!r} in {spec!r}")


def clean_source(title: str) -> str:
    """The window title without the browser's name."""
    return BROWSER_SUFFIX.sub("", (title or "").strip()).strip()


def build_block(text: str, source: str, user_id: str) -> dict | None:
    """The ``archive_blocks`` row for a captured selection, or None when it is empty."""
    body = (text or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not body:
        return None
    body = body[:MAX_CHARS]
    title = re.sub(r"\s+", " ", body[:TITLE_CHARS]).strip()
    content = f"{body}\n\nSource: {source}" if source else body
    return {"user_id": user_id, "title": title, "content": content, "tags": [TAG], "pillars": []}


class ArchiveClient:
    """Writes captured notes through PostgREST with the tracker's own login."""

    def __init__(self, supabase_url: str, anon_key: str, auth: SupabaseAuth,
                 http: Any | None = None, timeout: float = 20.0) -> None:
        base = supabase_url.rstrip("/")
        self.url = f"{base}/rest/v1/{TABLE}?select=id,title"
        self.embed_url = f"{base}/functions/v1/ai-embed-block"
        self.transcript_url = f"{base}/functions/v1/social-transcript"
        self.anon_key = anon_key
        self.auth = auth
        self.http = http or requests.Session()
        self.timeout = timeout

    def save(self, text: str, source: str = "") -> dict | None:
        """Insert one note; returns ``{"id", "title"}``, or None for empty text."""
        row = build_block(text, source, self.auth.user_id)
        if row is None:
            return None
        return self.insert(row)

    def insert(self, row: dict) -> dict:
        """Insert one ``archive_blocks`` row (refreshing the login once); returns ``{"id", "title"}``."""
        for attempt in (1, 2):
            headers = {**self.auth.headers(), "Content-Type": "application/json", "Prefer": "return=representation"}
            try:
                resp = self.http.post(self.url, headers=headers, json=row, timeout=self.timeout)
            except requests.RequestException as exc:
                raise SyncError(f"network error: {exc}") from exc
            if resp.status_code in (200, 201):
                body = resp.json()
                return body[0] if isinstance(body, list) and body else {"id": None, "title": row["title"]}
            if resp.status_code == 401 and attempt == 1:
                self.auth.refresh()
                continue
            if resp.status_code == 401:
                raise AuthRequired("token rejected twice")
            if resp.status_code != 429 and 400 <= resp.status_code < 500:
                raise SyncRejected(resp.status_code, resp.text)
            raise SyncError(f"HTTP {resp.status_code}: {resp.text[:300]}")
        raise AssertionError("unreachable")  # pragma: no cover - the loop always returns or raises

    def embed(self, block_id: str) -> None:
        """Best effort: index the note for semantic search, as the web app does."""
        try:
            self.http.post(self.embed_url, headers={**self.auth.headers(), "Content-Type": "application/json"},
                           json={"action": "embed", "blockId": block_id}, timeout=60)
        except Exception as exc:
            log.info("Embedding skipped for %s: %s", block_id, exc)

    def transcribe(self, url: str, block_id: str) -> bool:
        """Best effort: ask the server to fill the note from the video; True once it has started.

        The function answers ``{"status": "started"}`` at once and writes the note in the
        background, so the timeout only covers the hand-over.
        """
        try:
            resp = self.http.post(self.transcript_url, headers={**self.auth.headers(), "Content-Type": "application/json"},
                                  json={"url": url, "blockId": block_id}, timeout=60)
            if resp.status_code in (200, 201, 202):
                return True
            log.info("Transcript not started for %s: HTTP %s %s", block_id, resp.status_code, resp.text[:200])
        except Exception as exc:
            log.info("Transcript skipped for %s: %s", block_id, exc)
        return False


# -- Windows -----------------------------------------------------------------

VK_SHIFT, VK_CONTROL, VK_MENU, VK_LWIN, VK_RWIN, VK_C = 0x10, 0x11, 0x12, 0x5B, 0x5C, 0x43
KEYEVENTF_KEYUP = 0x2
WM_HOTKEY, WM_QUIT = 0x0312, 0x0012
CF_UNICODETEXT = 13
# An unassigned virtual key. Tapped while Alt or Win is still held, it makes Windows treat the
# later release as "Alt + some key" rather than a bare Alt: no menu-bar activation in the app in
# front (whose next keystroke, our Ctrl+C, would then "ding"), no Start menu, and no Alt+Shift
# keyboard-layout switch. The same trick AutoHotkey calls its menu mask key.
VK_MASK = 0xE8


def needs_release_mask(mods: int) -> bool:
    """True when a hotkey holds Alt or Win, whose bare release Windows would act on."""
    return bool(mods & (MOD_ALT | MOD_WIN))


def mask_modifier_release() -> None:  # pragma: no cover - Windows only
    user32 = ctypes.windll.user32
    user32.keybd_event(VK_MASK, 0, 0, 0)
    user32.keybd_event(VK_MASK, 0, KEYEVENTF_KEYUP, 0)


def foreground_title() -> str:  # pragma: no cover - Windows only
    try:
        import win32gui

        return win32gui.GetWindowText(win32gui.GetForegroundWindow()) or ""
    except Exception:
        return ""


def read_selection(timeout: float = 1.0) -> str | None:  # pragma: no cover - Windows only
    """Copy the selection in the window in front (Ctrl+C) and return it.

    Waits for the hotkey's own modifiers to be let go first, otherwise the
    app would see Alt+Shift+Ctrl+C. Returns None when nothing was copied.
    """
    import win32clipboard

    user32 = ctypes.windll.user32
    deadline = time.time() + 1.0
    while time.time() < deadline and any(user32.GetAsyncKeyState(vk) & 0x8000 for vk in (VK_SHIFT, VK_CONTROL, VK_MENU, VK_LWIN, VK_RWIN)):
        time.sleep(0.02)
    before = user32.GetClipboardSequenceNumber()
    user32.keybd_event(VK_CONTROL, 0, 0, 0)
    user32.keybd_event(VK_C, 0, 0, 0)
    user32.keybd_event(VK_C, 0, KEYEVENTF_KEYUP, 0)
    user32.keybd_event(VK_CONTROL, 0, KEYEVENTF_KEYUP, 0)
    end = time.time() + timeout
    while time.time() < end and user32.GetClipboardSequenceNumber() == before:
        time.sleep(0.03)
    if user32.GetClipboardSequenceNumber() == before:
        return None
    for _ in range(10):  # another app may hold the clipboard for a moment
        try:
            win32clipboard.OpenClipboard()
            try:
                if not win32clipboard.IsClipboardFormatAvailable(CF_UNICODETEXT):
                    return None
                return win32clipboard.GetClipboardData(CF_UNICODETEXT)
            finally:
                win32clipboard.CloseClipboard()
        except Exception:
            time.sleep(0.05)
    return None


def read_clipboard() -> str | None:  # pragma: no cover - Windows only
    """The clipboard's text as it is now (no Ctrl+C): the fallback when nothing is selected."""
    import win32clipboard

    for _ in range(10):
        try:
            win32clipboard.OpenClipboard()
            try:
                if not win32clipboard.IsClipboardFormatAvailable(CF_UNICODETEXT):
                    return None
                return win32clipboard.GetClipboardData(CF_UNICODETEXT)
            finally:
                win32clipboard.CloseClipboard()
        except Exception:
            time.sleep(0.05)
    return None


class HotkeyListener(threading.Thread):  # pragma: no cover - Windows only
    """Registers one global hotkey and calls ``on_press`` (on its own thread) when it fires."""

    def __init__(self, spec: str, on_press: Callable[[], None], on_fail: Callable[[str], None] | None = None,
                 setting: str = "capture_hotkey") -> None:
        super().__init__(name=f"mf-hotkey-{setting}", daemon=True)
        self.spec = spec
        self.setting = setting
        self.on_press = on_press
        self.on_fail = on_fail
        self._thread_id = 0
        self._stopped = threading.Event()

    def run(self) -> None:
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32
        msg = wintypes.MSG()
        user32.PeekMessageW(ctypes.byref(msg), None, 0, 0, 0)  # create the queue before stop() can post to it
        self._thread_id = kernel32.GetCurrentThreadId()
        if self._stopped.is_set():  # replaced before it got going
            return
        try:
            mods, vk = parse_hotkey(self.spec)
        except ValueError as exc:
            log.error("%s: %s", self.setting, exc)
            if self.on_fail:
                self.on_fail(f"Hotkey {self.spec!r} is not valid")
            return
        if not user32.RegisterHotKey(None, 1, mods | MOD_NOREPEAT, vk):
            log.error("Could not register %s (another app uses it?)", self.spec)
            if self.on_fail:
                self.on_fail(f"{self.spec} is taken by another app; set {self.setting} in config.json")
            return
        try:
            while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
                if msg.message == WM_HOTKEY:
                    if needs_release_mask(mods):
                        try:  # at once, while the user still holds the keys
                            mask_modifier_release()
                        except Exception:
                            log.debug("mask key failed", exc_info=True)
                    threading.Thread(target=self._fire, name="mf-capture-text", daemon=True).start()
        finally:
            user32.UnregisterHotKey(None, 1)

    def _fire(self) -> None:
        try:
            self.on_press()
        except Exception:
            log.exception("capture failed")

    def stop(self) -> None:
        self._stopped.set()
        if self._thread_id:
            ctypes.windll.user32.PostThreadMessageW(self._thread_id, WM_QUIT, 0, 0)
