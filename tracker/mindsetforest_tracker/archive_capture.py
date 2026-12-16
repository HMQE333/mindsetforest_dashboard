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

The hotkey can also be a side or wheel mouse button (mouse4, mouse5, mousemiddle),
with or without modifiers. Such a hotkey is a low-level mouse hook that hides the
click from other apps (so Back does not also happen); left and right are refused.
F13-F24 work without a modifier, since no one types them by accident.

Windows only (RegisterHotKey, the mouse hook, keybd_event, the clipboard). The pure parts
(hotkey parsing, the note, the upload) import and are tested on Linux.
"""
from __future__ import annotations

import ctypes
import logging
import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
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


MOUSE_BUTTONS = ("mouse4", "mouse5", "mousemiddle")  # side back, side forward, wheel click
REFUSED_MOUSE = ("mouseleft", "mouseright")  # a hotkey there would block normal clicking
# Numpad keys: separate from the top-row digits and operators. They type characters, so they need a
# modifier. With NumLock off the same keys send Home/End/arrows; the hotkey then does not fire.
NUMPAD_KEYS: dict[str, int] = {
    **{f"num{d}": 0x60 + d for d in range(10)},   # VK_NUMPAD0..VK_NUMPAD9
    "nummul": 0x6A, "numadd": 0x6B, "numsub": 0x6D, "numdot": 0x6E, "numdiv": 0x6F,
}
_BARE_KEY = re.compile(r"f(1[3-9]|2[0-4])")  # F13-F24 are not on normal keyboards: no modifier needed


@dataclass(frozen=True)
class Trigger:
    """A parsed hotkey. Exactly one of ``vk`` (a key) or ``mouse`` (a button) is set."""

    spec: str  # normalised: lowercase, "+"-joined, modifiers in the order given
    modifiers: tuple[str, ...]  # "alt", "ctrl", "shift", "win", each at most once
    vk: int | None = None  # the virtual-key code for RegisterHotKey
    mouse: str | None = None  # "mouse4", "mouse5" or "mousemiddle"

    @property
    def reg_mods(self) -> int:
        """The RegisterHotKey modifier bits (without MOD_NOREPEAT)."""
        return sum(MODIFIERS[m] for m in self.modifiers)


def parse_trigger(spec: str) -> Trigger:
    """``"alt+shift+s"``, ``"f13"``, ``"ctrl+mouse4"`` -> a Trigger; ValueError with the reason otherwise.

    One non-modifier token: a letter, a digit, F1-F24 or a mouse button (mouse4, mouse5,
    mousemiddle). A letter, digit, F1-F12 or mouse button needs a modifier; F13-F24 do not. mouseleft and mouseright are refused: a hotkey there would block clicking.
    """
    tokens = [p.strip().lower() for p in (spec or "").split("+") if p.strip()]
    if not tokens:
        raise ValueError("the hotkey is empty")
    mods: list[str] = []
    key: str | None = None
    for tok in tokens:
        if tok in MODIFIERS:
            name = "ctrl" if tok == "control" else tok
            if name in mods:
                raise ValueError(f"{tok!r} appears twice in {spec!r}")
            mods.append(name)
        elif tok in REFUSED_MOUSE:
            raise ValueError(f"{tok} cannot be a hotkey: it would block normal clicking")
        elif tok.startswith("mouse") and tok not in MOUSE_BUTTONS:
            raise ValueError(f"unknown mouse button {tok!r} in {spec!r}; use mouse4, mouse5 or mousemiddle")
        elif key is None:
            key = tok
        else:
            raise ValueError(f"more than one key in {spec!r}")
    if key is None:
        raise ValueError(f"{spec!r} needs a key or mouse button as well as modifiers, e.g. alt+shift+s")
    if key in NUMPAD_KEYS:
        if not mods:
            raise ValueError(f"{spec!r} needs a modifier with the numpad key, e.g. ctrl+num1 (NumLock must be on)")
        return Trigger(_join(mods, key), tuple(mods), vk=NUMPAD_KEYS[key])
    if key in MOUSE_BUTTONS:
        if not mods:
            raise ValueError(f"{spec!r} needs a modifier with the mouse button, e.g. ctrl+mouse4, so Back and Forward keep working")
        return Trigger(_join(mods, key), tuple(mods), mouse=key)
    if len(key) == 1 and key.isascii() and key.isalnum():
        if not mods:
            raise ValueError(f"{spec!r} needs a modifier and a key, e.g. alt+shift+s")
        return Trigger(_join(mods, key), tuple(mods), vk=ord(key.upper()))
    m = re.fullmatch(r"f([1-9]|1\d|2[0-4])", key)
    if m:
        if not mods and not _BARE_KEY.fullmatch(key):
            raise ValueError(f"{spec!r} needs a modifier and a key, e.g. ctrl+f5 (F13-F24 work alone)")
        return Trigger(_join(mods, key), tuple(mods), vk=0x70 + int(m.group(1)) - 1)
    raise ValueError(f"unknown key {key!r} in {spec!r}; use a letter, digit, F1-F24, num0-num9, numadd, numsub, nummul, numdiv, numdot or a mouse button")


def _join(mods: list[str], key: str) -> str:
    return "+".join([*mods, key])


def parse_hotkey(spec: str) -> tuple[int, int]:
    """``"alt+shift+s"`` -> (RegisterHotKey modifiers, virtual-key code) for a key hotkey.

    A mouse-button hotkey has no RegisterHotKey form: use ``parse_trigger`` for it.
    """
    trigger = parse_trigger(spec)
    if trigger.mouse:
        raise ValueError(f"{spec!r} is a mouse button, not a key hotkey")
    return trigger.reg_mods, trigger.vk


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
WH_MOUSE_LL = 14
WM_MBUTTONDOWN, WM_MBUTTONUP, WM_XBUTTONDOWN, WM_XBUTTONUP = 0x0207, 0x0208, 0x020B, 0x020C
# token -> (press message, release message, XBUTTON number; None for the wheel click)
_MOUSE_MESSAGES = {
    "mousemiddle": (WM_MBUTTONDOWN, WM_MBUTTONUP, None),
    "mouse4": (WM_XBUTTONDOWN, WM_XBUTTONUP, 1),
    "mouse5": (WM_XBUTTONDOWN, WM_XBUTTONUP, 2),
}
_MODIFIER_VKS = {"ctrl": (VK_CONTROL,), "alt": (VK_MENU,), "shift": (VK_SHIFT,), "win": (VK_LWIN, VK_RWIN)}


def _modifiers_down(names: tuple[str, ...]) -> bool:  # pragma: no cover - Windows only
    user32 = ctypes.windll.user32
    return all(any(user32.GetAsyncKeyState(vk) & 0x8000 for vk in _MODIFIER_VKS[m]) for m in names)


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
        self._trigger: Trigger | None = None
        self._hook = 0  # the mouse hook handle, for a mouse-button hotkey
        self._hook_proc: Any = None  # kept alive: Windows calls it from the message loop
        self._swallow_up = False  # the trigger button's release is hidden too, once its press was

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
            self._trigger = parse_trigger(self.spec)
        except ValueError as exc:
            log.error("%s: %s", self.setting, exc)
            if self.on_fail:
                self.on_fail(f"Hotkey {self.spec!r} is not valid")
            return
        if self._trigger.mouse:
            self._hook = self._install_mouse_hook(user32, kernel32)
            if not self._hook:
                log.error("Could not hook %s", self.spec)
                if self.on_fail:
                    self.on_fail(f"{self.spec} could not be set up; set {self.setting} in config.json")
                return
        elif not user32.RegisterHotKey(None, 1, self._trigger.reg_mods | MOD_NOREPEAT, self._trigger.vk):
            log.error("Could not register %s (another app uses it?)", self.spec)
            if self.on_fail:
                self.on_fail(f"{self.spec} is taken by another app; set {self.setting} in config.json")
            return
        try:
            while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
                if msg.message == WM_HOTKEY:
                    self._start_capture()
        finally:
            if self._hook:
                user32.UnhookWindowsHookEx(self._hook)
            else:
                user32.UnregisterHotKey(None, 1)

    def _install_mouse_hook(self, user32: Any, kernel32: Any) -> int:
        """A low-level mouse hook (WH_MOUSE_LL); it runs on this thread's message loop."""
        from ctypes import wintypes

        self._hook_proc = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM)(self._on_mouse)
        # Without argtypes ctypes passes a Python int as a 32-bit C int, which truncates pointers
        # (hMod, the lParam of every mouse event) on 64-bit Windows. Declare each signature used here.
        user32.SetWindowsHookExW.argtypes = [ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD]
        user32.SetWindowsHookExW.restype = ctypes.c_void_p
        user32.CallNextHookEx.argtypes = [ctypes.c_void_p, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM]
        user32.CallNextHookEx.restype = ctypes.c_ssize_t
        user32.UnhookWindowsHookEx.argtypes = [ctypes.c_void_p]
        kernel32.GetModuleHandleW.argtypes = [ctypes.c_wchar_p]
        kernel32.GetModuleHandleW.restype = ctypes.c_void_p
        return user32.SetWindowsHookExW(WH_MOUSE_LL, self._hook_proc, kernel32.GetModuleHandleW(None), 0) or 0

    def _on_mouse(self, n_code: int, w_param: int, l_param: int) -> int:
        """The trigger button with its modifiers held starts a capture and is swallowed (so Back does not also happen).

        Must never raise and must stay fast: it only starts a thread, as WM_HOTKEY does.
        """
        user32 = ctypes.windll.user32
        try:
            down, up, xbutton = _MOUSE_MESSAGES[self._trigger.mouse]
            if n_code >= 0 and w_param in (down, up):
                data = ctypes.c_uint32.from_address(l_param + 8).value  # MSLLHOOKSTRUCT.mouseData: after the POINT
                if xbutton is None or data >> 16 == xbutton:
                    if w_param == up and self._swallow_up:
                        self._swallow_up = False
                        return 1
                    if w_param == down and _modifiers_down(self._trigger.modifiers):
                        self._swallow_up = True
                        self._start_capture()
                        return 1
        except Exception:  # an exception here would stop the whole mouse
            log.exception("mouse hook")
        return user32.CallNextHookEx(None, n_code, w_param, l_param)

    def _start_capture(self) -> None:
        threading.Thread(target=self._fire, name="mf-capture-text", daemon=True).start()

    def _fire(self) -> None:
        try:
            self.on_press()
        except Exception:
            log.exception("capture failed")

    def stop(self) -> None:
        self._stopped.set()
        if self._thread_id:
            ctypes.windll.user32.PostThreadMessageW(self._thread_id, WM_QUIT, 0, 0)
