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
from datetime import date, datetime, time as dtime, timedelta, timezone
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


# -- "Z archiwum": the days a year or two, or 1, 3 or 6 months, before today ---------------

ECHO_AGES = (("rok temu", 12), ("2 lata temu", 24), ("miesiąc temu", 1), ("3 mies. temu", 3), ("6 mies. temu", 6))


def months_before(day: date, months: int) -> date:
    """``day`` moved back by whole months, clamped to the month's last day (31 Mar - 1 = 28/29 Feb)."""
    y, m = divmod(day.year * 12 + day.month - 1 - months, 12)
    m += 1
    last = (date(y + (m == 12), m % 12 + 1, 1) - timedelta(days=1)).day
    return date(y, m, min(day.day, last))


def _utc(day: date, tz: Any = None) -> str:
    start = datetime.combine(day, dtime.min).replace(tzinfo=tz) if tz else datetime.combine(day, dtime.min).astimezone()
    return start.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def echo_windows(today: date, tz: Any = None) -> list[tuple[str, str, str]]:
    """``(reason, start, end)`` for each local day to look back at, as UTC instants for PostgREST."""
    out = []
    for reason, months in ECHO_AGES:
        day = months_before(today, months)
        out.append((reason, _utc(day, tz), _utc(day + timedelta(days=1), tz)))
    return out


def parse_created(value: str) -> datetime | None:
    """A PostgREST timestamp (``2026-12-19T12:03:00.123+00:00`` or ``...Z``) in local time."""
    try:
        at = datetime.fromisoformat((value or "").strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return (at if at.tzinfo else at.replace(tzinfo=timezone.utc)).astimezone()


def echo_reason(created_at: str, today: date) -> str | None:
    """"rok temu", "3 mies. temu" ... for a note saved on one of the echo days, else None."""
    at = parse_created(created_at)
    if at is None:
        return None
    for reason, months in ECHO_AGES:
        if months_before(today, months) == at.date():
            return reason
    return None


class ArchiveClient:
    """Writes captured notes, and reads the recent ones, through PostgREST with the tracker's own login."""

    def __init__(self, supabase_url: str, anon_key: str, auth: SupabaseAuth,
                 http: Any | None = None, timeout: float = 20.0) -> None:
        base = supabase_url.rstrip("/")
        self.base = base
        self.table_url = f"{base}/rest/v1/{TABLE}"
        self.url = f"{self.table_url}?select=id,title"
        self.reviews_url = f"{base}/rest/v1/block_reviews"
        self.related_url = f"{base}/rest/v1/rpc/related_archive_blocks"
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

    def _send(self, method: str, url: str, *, json: Any = None, params: dict | None = None,
              prefer: str = "") -> Any:
        """One PostgREST call, refreshing the login once on 401; returns the 2xx response.

        Raises SyncError (network, 5xx, 429), SyncRejected (other 4xx), AuthRequired (401 twice).
        """
        for attempt in (1, 2):
            headers = self.auth.headers()
            if json is not None:
                headers["Content-Type"] = "application/json"
            if prefer:
                headers["Prefer"] = prefer
            try:
                if method == "GET":
                    resp = self.http.get(url, headers=headers, params=params, timeout=self.timeout)
                else:
                    resp = self.http.post(url, headers=headers, json=json, timeout=self.timeout)
            except requests.RequestException as exc:
                raise SyncError(f"network error: {exc}") from exc
            if 200 <= resp.status_code < 300:
                return resp
            if resp.status_code == 401 and attempt == 1:
                self.auth.refresh()
                continue
            if resp.status_code == 401:
                raise AuthRequired("token rejected twice")
            if resp.status_code != 429 and 400 <= resp.status_code < 500:
                raise SyncRejected(resp.status_code, resp.text)
            raise SyncError(f"HTTP {resp.status_code}: {resp.text[:300]}")
        raise AssertionError("unreachable")  # pragma: no cover - the loop always returns or raises

    def insert(self, row: dict) -> dict:
        """Insert one ``archive_blocks`` row (refreshing the login once); returns ``{"id", "title"}``."""
        resp = self._send("POST", self.url, json=row, prefer="return=representation")
        try:
            body = resp.json()
        except ValueError:
            body = None
        return body[0] if isinstance(body, list) and body else {"id": None, "title": row["title"]}

    def recent(self, limit: int = 50) -> list[dict]:
        """The newest notes, newest first: ``id, title, content, created_at, tags``. Raises like ``insert``."""
        resp = self._send("GET", self.table_url, params={
            "select": "id,title,content,created_at,tags", "order": "created_at.desc", "limit": str(int(limit))})
        body = resp.json()
        return [b for b in body if isinstance(b, dict) and b.get("id")] if isinstance(body, list) else []

    def related(self, block_id: str, k: int = 3) -> list[dict]:
        """Notes close in meaning to ``block_id``: ``[{"id", "similarity", "title"}]``, best first.

        Quiet: an empty list when the RPC is missing (404 / PGRST202, not deployed yet),
        the note has no embedding yet, or anything fails.
        """
        if not block_id:
            return []
        try:
            resp = self._send("POST", self.related_url, json={"p_block": block_id, "p_k": int(k)})
            body = resp.json()
        except SyncRejected as exc:
            if exc.status != 404 and "PGRST202" not in str(exc):
                log.info("Related notes skipped for %s: %s", block_id, exc)
            return []
        except Exception as exc:
            log.info("Related notes skipped for %s: %s", block_id, exc)
            return []
        hits: list[dict] = []
        for item in body if isinstance(body, list) else []:
            try:
                hits.append({"id": str(item["id"]), "similarity": float(item["similarity"])})
            except (KeyError, TypeError, ValueError):
                continue
        hits = [h for h in hits if h["id"] != block_id]
        hits.sort(key=lambda h: h["similarity"], reverse=True)
        hits = hits[:k]
        if not hits:
            return []
        try:
            resp = self._send("GET", self.table_url, params={
                "select": "id,title", "id": "in.(" + ",".join(h["id"] for h in hits) + ")"})
            titles = {str(b.get("id")): (b.get("title") or "").strip() for b in resp.json() if isinstance(b, dict)}
        except Exception as exc:
            log.info("Related titles skipped for %s: %s", block_id, exc)
            return []
        return [{**h, "title": titles[h["id"]]} for h in hits if titles.get(h["id"])]

    def review(self, block_id: str, rating: int) -> bool:
        """Best effort: one ``block_reviews`` row (2 = later, 3 = seen), as the web app's Digest writes."""
        try:
            self._send("POST", self.reviews_url, prefer="return=minimal",
                       json={"user_id": self.auth.user_id, "block_id": block_id, "rating": int(rating)})
            return True
        except Exception as exc:
            log.info("Review not saved for %s: %s", block_id, exc)
            return False

    def echo(self, today: date | None = None) -> dict | None:
        """One note saved on this day a year or two ago, or 1, 3 or 6 months ago ("Z archiwum").

        ``{"id", "title", "content", "created_at", "reason"}`` or None when no note fits.
        Raises like ``insert`` (the caller keeps nothing in that case and asks again later).
        """
        today = today or date.today()
        windows = echo_windows(today)
        clause = ",".join(f"and(created_at.gte.{start},created_at.lt.{end})" for _, start, end in windows)
        resp = self._send("GET", self.table_url, params={
            "select": "id,title,content,created_at", "or": f"({clause})",
            "order": "created_at.desc", "limit": "1"})
        body = resp.json()
        item = body[0] if isinstance(body, list) and body and isinstance(body[0], dict) else None
        if not item or not item.get("id"):
            return None
        return {**item, "reason": echo_reason(str(item.get("created_at") or ""), today) or "z archiwum"}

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


# config.json's mask_alt (default on): the rollback switch for the mask key. Set by TrackerApp.
_release_mask = True


def set_release_mask(on: bool) -> None:
    """Turn the mask key on or off for every hotkey (config ``mask_alt``)."""
    global _release_mask
    _release_mask = bool(on)


def release_mask_enabled() -> bool:
    return _release_mask


def mask_modifier_release() -> None:
    """Tap the mask key (down, up). Windows only; callers guard it."""
    user32 = ctypes.windll.user32
    user32.keybd_event(VK_MASK, 0, 0, 0)
    user32.keybd_event(VK_MASK, 0, KEYEVENTF_KEYUP, 0)


def _mask_quietly() -> None:
    if not _release_mask:
        return
    try:
        mask_modifier_release()
    except Exception:
        log.debug("mask key failed", exc_info=True)


def foreground_title() -> str:  # pragma: no cover - Windows only
    try:
        import win32gui

        return win32gui.GetWindowText(win32gui.GetForegroundWindow()) or ""
    except Exception:
        return ""


def read_selection(timeout: float = 1.0) -> str | None:
    """Copy the selection in the window in front (Ctrl+C) and return it.

    Taps the mask key first (a second guard after the hotkey thread's: Alt may
    still be down), then waits for the hotkey's own modifiers to be let go,
    otherwise the app would see Alt+Shift+Ctrl+C. Returns None when nothing was copied.
    Windows only (tested on Linux with a fake user32).
    """
    import win32clipboard

    _mask_quietly()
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


class HotkeyListener(threading.Thread):
    """Registers one global hotkey and calls ``on_press`` (on its own thread) when it fires.

    Windows only (tested on Linux with a fake user32).
    """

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
                        _mask_quietly()  # at once, while the user still holds the keys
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
