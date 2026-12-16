"""One owner thread for the tray's capture palette and transient receipts.

No clipboard polling, no browser automation, no disk drafts. Only the user's
explicit Paste / selection gesture reads content. Workers never touch Tk.
"""
from __future__ import annotations

import logging
import queue
import threading
import time
import webbrowser
from urllib.parse import urlsplit, urlunsplit, urlencode
from typing import Any

log = logging.getLogger(__name__)
BG, SURFACE, EDGE = "#101016", "#191922", "#30303d"
FG, MUTED, LILAC, PURPLE = "#f6f5fb", "#aaaabd", "#c5acff", "#7546db"
MINT, ERROR = "#70e3bf", "#ff9d98"


def archive_url(base: str, note: str = "") -> str:
    u = urlsplit(base)
    if u.scheme not in ("https", "http") or not u.netloc:
        return ""
    return urlunsplit((u.scheme, u.netloc, u.path, urlencode({"note": note} if note else {"open": "archive"}), ""))


def shortcut(spec: str | None) -> str:
    return " + ".join(part.strip().title() for part in spec.split("+")) if spec else "Wyłączony"


class Palette:
    def __init__(self, app: Any):
        self.app = app
        self.commands = queue.Queue()
        self.lock = threading.Lock()
        self.thread = None
        self.active = False
        self.selection_lock = threading.Lock()

    def post(self, action, *args):
        self.commands.put((action, args))
        with self.lock:
            if not self.thread or not self.thread.is_alive():
                self.thread = threading.Thread(target=self._run, name="archive-palette", daemon=True)
                self.thread.start()

    def _run(self):
        import tkinter as tk
        from . import screenshot_capture as sc
        sc._dpi_aware_thread()
        root = tk.Tk()
        root.withdraw()
        self.root = root
        self.receipt = None
        self.photo = None
        self.image = None
        self.source = ""
        self.saved_url = ""
        self.tk = tk
        self.busy = False
        self._build()

        def pump():
            try:
                while True:
                    name, args = self.commands.get_nowait()
                    try:
                        getattr(self, "_" + name)(*args)
                    except Exception:
                        log.exception("Capture UI operation failed")
                        self._notice("Nie udało się wykonać operacji", ERROR)
            except queue.Empty:
                pass
            if self.app._stop.is_set():
                root.destroy()
            else:
                root.after(32, pump)
        root.after(0, pump)
        root.mainloop()

    def _build(self):
        tk, root = self.tk, self.root
        root.title("MindsetForest  /  Archive  /  Inbox")
        root.configure(bg=BG)
        root.protocol("WM_DELETE_WINDOW", self._hide)
        root.bind("<Escape>", lambda e: self._hide())
        root.bind("<Control-Return>", lambda e: self._save())
        root.bind("<Control-v>", self._paste)
        root.bind("<Control-V>", self._paste)
        root.attributes("-topmost", True)
        root.resizable(True, True)
        self.scale = max(1, root.winfo_fpixels("1i") / 96)
        w, h = int(498*self.scale), int(492*self.scale)
        root.geometry(f"{w}x{min(h,root.winfo_screenheight()-90)}")
        root.minsize(420, 400)

        def label(parent, text, color=MUTED, size=10, bold=False, bg=BG):
            return tk.Label(parent, text=text, fg=color, background=bg, anchor="w",
                            font=("Segoe UI", size, "bold" if bold else "normal"))

        def button(parent, text, command, primary=False):
            # Real keyboard-focusable buttons with a DPI-sized, antialiased background.
            from PIL import Image, ImageDraw, ImageTk
            import tkinter.font as tkfont
            font = tkfont.Font(root=root, family="Segoe UI", size=10, weight="bold")
            pad = int(14*self.scale)
            height = int(38*self.scale)
            base = parent.cget("bg")
            blank = tk.PhotoImage(master=root,width=1,height=1)
            b = tk.Button(parent, text=text, command=command, bg=base, fg=FG, bd=0, image=blank,
                          activebackground=base, activeforeground=FG, disabledforeground=MUTED,
                          relief="flat", overrelief="flat", cursor="hand2", font=font, compound="center",
                          width=font.measure(text)+2*pad, height=height, padx=0, pady=0,
                          highlightthickness=0, takefocus=True)
            b.face = blank
            def paint(event=None):
                w = b.winfo_width()
                if w < 8:
                    return
                h = b.winfo_height()
                focus = b.focus_get() == b
                hover = b.winfo_containing(*b.winfo_pointerxy()) == b
                fill = ("#8b58f0" if hover else PURPLE) if primary else ("#2c293d" if hover else "#20202c")
                if text == "Wyczyść" and not hover:
                    fill = SURFACE
                img = Image.new("RGB", (w*3,h*3), base)
                ImageDraw.Draw(img).rounded_rectangle((0,0,w*3-1,h*3-1), radius=int(30*self.scale),
                    fill=fill, outline=LILAC if focus else fill, width=4)
                b.face = ImageTk.PhotoImage(img.resize((w,h),Image.Resampling.LANCZOS),master=root)
                b.configure(image=b.face)
            for ev in ("<Configure>","<Enter>","<Leave>","<FocusIn>","<FocusOut>"):
                b.bind(ev, paint)
            b.bind("<Return>",lambda e: b.invoke())
            return b

        body = tk.Frame(root, bg=BG)
        body.pack(fill="both", expand=True, padx=22, pady=18)
        bar = tk.Frame(body, bg=BG)
        bar.pack(fill="x")
        label(bar, "✦", LILAC, 18, True).pack(side="left")
        label(bar, " Inbox ", FG, 17, True).pack(side="left")
        self.inbox_key = label(bar, "", LILAC, 9)
        self.inbox_key.pack(side="left", padx=8)
        button(bar, "Ustawienia", self._settings).pack(side="right")
        self.account = label(body, "")
        self.account.pack(fill="x", pady=(3,12))
        actions = tk.Frame(body, bg=BG)
        actions.pack(fill="x")
        self.paste = button(actions, "▤    Wklej ze schowka", self._paste)
        self.paste.pack(side="left", fill="x", expand=True, padx=(0,5))
        self.shot = button(actions, "⊹    Zrzut ekranu", self._region)
        self.shot.pack(side="right", fill="x", expand=True, padx=(5,0))
        keys = tk.Frame(body, bg=BG)
        keys.pack(fill="x", pady=(5,12))
        self.text_key = label(keys, "", LILAC, 9)
        self.text_key.pack(side="left")
        self.shot_key = label(keys, "", LILAC, 9)
        self.shot_key.pack(side="right")

        foot = tk.Frame(body, bg=BG)
        foot.pack(side="bottom", fill="x", pady=(12,0))
        self.open_button = button(foot, "Archive  ↗", self._open)
        self.open_button.pack(side="left")
        self.submit = button(foot, "Zapisz    Ctrl + Enter", self._save, True)
        self.submit.pack(side="right")
        self.status = label(body, "", MUTED, 10)
        self.status.pack(side="bottom", fill="x", pady=(9,0))
        frame = tk.Frame(body, bg=SURFACE, highlightthickness=1, highlightbackground=EDGE)
        frame.pack(fill="both", expand=True)
        self.clear = button(frame, "Wyczyść", self._clear)
        self.clear.pack(side="bottom", anchor="e")
        self.editor = tk.Text(frame, bg=SURFACE, fg=FG, bd=0, insertbackground=LILAC,
                              highlightthickness=0, padx=14, pady=12, wrap="word", undo=True,
                              font=("Segoe UI", 12), width=1, height=2, selectbackground=PURPLE)
        self.editor.pack(fill="both", expand=True)
        # Intercept the virtual paste event before the Text class inserts a second copy.
        self.editor.bind("<<Paste>>", self._paste)
        self.editor.bind("<KeyRelease>", self._count)
        self.editor.bind("<FocusIn>", lambda e: frame.configure(highlightbackground="#51406f"))
        self.editor.bind("<FocusOut>", lambda e: frame.configure(highlightbackground=EDGE))
        self.editor.bind("<Control-Return>", lambda e: (self._save(), "break")[1])
        self.preview = tk.Label(frame, bg=SURFACE, fg=FG)
        self.preview.bind("<Configure>", self._resize)
        self._notice("Ctrl + V   ·   Wklej tekst, link lub obraz")

    def _count(self, event=None):
        if self.busy or self.image is not None:
            return
        n = len(self.editor.get("1.0", "end-1c").strip())
        self._notice(f"Archive   /   Inbox      ·      {n} znaków" if n else "Ctrl + V   ·   Wklej tekst, link lub obraz")

    def _notice(self, text, color=MUTED):
        self.status.configure(text=text, fg=color)

    def _open(self):
        webbrowser.open(self.saved_url or archive_url(self.app.dashboard_url))

    def _settings(self):
        if self.busy or self._has_draft():
            self._notice("Przed zmianą ustawień zapisz lub wyczyść szkic.", ERROR)
            return
        self._hide()
        self.app.open_settings()

    def _hide(self):
        self.root.withdraw()
        self.active = False

    def _show(self, hint=""):
        self.active = True
        self._labels()
        if hint:
            self._notice(hint, LILAC)
        self.root.deiconify()
        self.root.lift()
        if not self.busy and self.image is None and not hint:
            self._count()
        self.root.focus_force()
        if self.image is None:
            self.editor.focus_set()

    def _labels(self):
        a = self.app
        text = a._hotkey_spec if a._hotkey_spec is not None else a.config.capture_hotkey
        self.inbox_key.configure(text=shortcut(getattr(a,"inbox_key","alt+shift+n")))
        unavailable = getattr(a, "unavailable_keys", set())
        for widget, label, key in ((self.text_key, "Zaznaczenie", text), (self.shot_key, "Zrzut", a._screenshot_spec)):
            widget.configure(text=label + "   " + ("Skrót zajęty" if key in unavailable else shortcut(key)),
                             fg=ERROR if key in unavailable else LILAC)
        self.account.configure(text="Zaloguj się z menu ikony, aby zapisywać" if a.needs_login()
                               else (a.archive_line() or "Szybki zapis  ·  MindsetForest")[:62])

    def _has_draft(self):
        return self.image is not None or bool(self.editor.get("1.0", "end-1c").strip())

    def _clear(self):
        if self.busy:
            return
        self.image = self.photo = None
        self.source = ""
        self.preview.configure(image="")
        self.preview.pack_forget()
        self.editor.pack(fill="both", expand=True)
        self.editor.delete("1.0", "end")
        self.editor.edit_reset()
        self.submit.configure(text="Zapisz    Ctrl + Enter")
        self.editor.focus_set()
        self._notice("Ctrl + V   ·   Wklej tekst, link lub obraz")

    def _resize(self, event):
        if self.image is None or min(event.width,event.height) < 10:
            return
        from PIL import ImageTk
        thumb = self.image.copy()
        thumb.thumbnail((event.width-6, event.height-6))
        self.photo = ImageTk.PhotoImage(thumb, master=self.root)
        self.preview.configure(image=self.photo)

    def _picture(self, image, source=""):
        self.image, self.source = image, source
        self.editor.pack_forget()
        self.preview.pack(fill="both", expand=True)
        self._notice(f"{image.width} × {image.height} px   ·   Prywatny obraz   ·   Sprawdź przed zapisem", LILAC)

    def _paste(self, event=None):
        if self.busy or self.image is not None:
            return "break"
        from PIL import ImageGrab, Image
        try:
            text = self.root.clipboard_get()
        except self.tk.TclError:
            text = ""
        if text:
            self.editor.focus_set()
            if self.editor.tag_ranges("sel"):
                self.editor.delete("sel.first","sel.last")
            self.editor.insert("insert",text)
            self._notice("Sprawdź treść i naciśnij Ctrl + Enter.", LILAC)
        else:
            image = ImageGrab.grabclipboard()
            if isinstance(image, Image.Image) and not self._has_draft():
                self._picture(image)
            else:
                self._notice("Potrzebny jest tekst lub obraz i pusty szkic.", ERROR)
        return "break"

    def _recover(self, text, title):
        if not self.busy and not self._has_draft():
            self.editor.insert("1.0", text)
            self.source = title
        self._show("Nie zapisano. Sprawdź szkic i spróbuj ponownie.")

    def _region(self, source=""):
        if self.busy or self._has_draft():
            self._show("Najpierw zapisz lub wyczyść bieżący szkic.")
            return
        if not self.selection_lock.acquire(False):
            return
        visible = self.active
        self._hide()
        if self.receipt is not None:
            self.receipt.destroy()
            self.receipt = None
        def select():
            from . import screenshot_capture as sc
            try:
                rect = sc.select_region()
                if rect is not None:
                    self._picture(sc.grab(rect),source)
                    self._show()
                elif visible:
                    self._show()
            except Exception:
                log.exception("Region selection failed")
                self._show("Nie udało się pobrać obrazu. Spróbuj Win + Shift + S i wklej.")
            finally:
                self.selection_lock.release()
        self.root.after(160, select)

    def _save(self):
        if self.busy:
            return
        text = self.editor.get("1.0","end-1c").strip()
        image, source = self.image, self.source
        if not text and image is None:
            self._notice("Dodaj treść przed zapisem.", ERROR)
            return
        self.busy = True
        self.submit.configure(text="Zapisuję…")
        self._notice("Zapisuję w Archive…", LILAC)
        for w in (self.editor,self.submit,self.paste,self.shot,self.clear):
            w.configure(state="disabled")
        def work():
            try:
                result = self.app.save_screenshot(image,source) if image is not None else self.app.save_capture(text,source)
            except Exception:
                log.exception("Capture worker failed")
                self.post("done", None)
                return
            self.post("done", result)
            if image is not None:
                self.app.confirm_screenshot(result)
            else:
                self.app.confirm_capture(result)
        threading.Thread(target=work, daemon=True).start()

    def _done(self, result):
        self.busy = False
        for w in (self.editor,self.submit,self.paste,self.shot,self.clear):
            w.configure(state="normal")
        self.submit.configure(text="Zapisz    Ctrl + Enter")
        if result and result.ok:
            self._clear()
            self.saved_url = result.open_url
            self.open_button.configure(text="Otwórz  ↗")
            self._labels()
            self._notice("✓  Zapisano w Archive", MINT)
        else:
            self.submit.configure(text="Ponów    Ctrl + Enter")
            message = result.message if result else "Nie udało się potwierdzić zapisu."
            if message.startswith("Couldn"):
                message = "Brak potwierdzenia. Sprawdź połączenie przed ponowieniem."
            elif message.startswith("Sign in"):
                message = "Zaloguj się z menu ikony, aby zapisać szkic."
            self._notice(message[:65], ERROR)

    def _receipt(self, text, color=MINT, url=""):
        if self.receipt is not None:
            self.receipt.destroy()
        tk = self.tk
        win = self.receipt = tk.Toplevel(self.root)
        win.withdraw()
        win.overrideredirect(True)
        win.attributes("-topmost", True)
        card = tk.Frame(win, bg=SURFACE, highlightbackground=EDGE, highlightthickness=1)
        card.pack(fill="both", expand=True)
        tk.Label(card, text=text, font=("Segoe UI", 10, "bold"), fg=color,
                 bg=SURFACE, padx=18, pady=13).pack(side="left")
        def close():
            if self.receipt is win:
                win.destroy()
                self.receipt = None
        if url:
            tk.Button(card, text="Otwórz  ↗", command=lambda: (webbrowser.open(url),close()),
                      bg=SURFACE, fg=LILAC, activebackground=BG, activeforeground=FG,
                      cursor="hand2", relief="flat", bd=0, padx=14, font=("Segoe UI",10)).pack(side="right")
        win.update_idletasks()
        x = (win.winfo_screenwidth()-win.winfo_reqwidth())//2
        y = win.winfo_screenheight()-win.winfo_reqheight()-int(92*self.scale)
        win.geometry(f"+{x}+{max(0,y)}")
        win.deiconify()
        win.after(3400,close)
