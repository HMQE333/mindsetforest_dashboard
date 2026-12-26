# MindsetForest Companion

A community plugin for [LearnHarness](https://github.com/amosblomqvist/learnharness) 0.9.3 or newer.
It adds one button to the top bar of a lesson and one page called **Board**. [Po polsku](#po-polsku) below.

## What it does

**Board.** Say or type what you want to see: "how insulin keeps blood sugar steady". A picture drawn by
[manim](https://github.com/3b1b/manim), the tool behind 3Blue1Brown, appears first, then its animation, with
sliders that redraw it while you drag. "What if it reacts twice as late?" changes the same picture. The board
thinks in boxes: 32 ready animations whose words and numbers can be anything. A model picks the box, or a chain of
up to three, and dresses it as your subject. What it has shown once it remembers, and draws again without a model.
When nothing fits you get the nearest box now, while a new one is written, checked and offered. The tutor can use
the board too, and the picture then stands in the lesson.

**Context.** Packs you switch on and off: what you are after, who you want to become, what you already know well.
Typed by hand, read from an Obsidian folder, or taken from MindsetForest. While a pack is on, the tutor aims
examples at your goal and explains new things through what you hold, and has to say where the likeness breaks.
Switched on inside a lesson, it writes a short note: why this subject matters for you, and a few analogies.

**Byproduct.** Say what is useful to you: video ideas, metaphors, stories, anecdotes, memory-palace images,
mnemonics, questions, or your own words. A background worker collects it from the lesson you are having anyway. It
never interrupts: no message, no sound, one number on one button. Each find quotes the passage it came from and can
go to Obsidian or to your Archive.

**MindsetForest.** "Based on my archive, what do I know about habits?" The tutor searches your Archive, reads
notes, and saves one when you ask for it.

Everything of ours is in Polish and English. The app around it is in English.

## Install

1. Download `mindsetforest-companion-<version>.zip` from a release, or make it yourself with `npm run pack`.
2. In LearnHarness open **Settings > Community plugins**, leave Restricted mode, and press the folder button next to
   **Installed plugins**. In a browser, open `plugins/` in your LearnHarness data folder.
3. Unpack the ZIP there into `mindsetforest-companion/dist/`, so that `mindsetforest-companion/dist/manifest.json`
   exists.
4. Press **Refresh plugins** and switch it on.

For a newer version replace `dist/` and restart LearnHarness. `data/` next to it holds everything of yours.

## Set up

| For | Do this |
|---|---|
| Anything that thinks | Have a model in the app's Settings. The plugin uses your Cheap model, and your Strong one to write new boxes. Each use can get its own model in the plugin's settings. |
| Board | Open the board and press **Prepare the board**. It installs manim into the plugin's own folder: no terminal, no LaTeX, no ffmpeg. About 660 MB on disk (have 1.5 GB free), and Python is downloaded when the computer has none that fits. |
| Obsidian | Paste or pick the vault folder in a context. To save finds, choose the vault in the plugin's settings. |
| MindsetForest | In MindsetForest open **Settings > Agents**, make a key, and paste key and address into the plugin's settings. Give it `read`, and `notes` if it may save. |

The board needs 64-bit Windows, macOS or x64 Linux with OpenGL 3.3; software rendering is enough. There are no
ready-made packages for Linux on ARM. Without the engine, a key or a vault the rest keeps working, and each
part says what it is missing.

Shortcuts: `Ctrl+Shift+O` board, `Ctrl+Shift+K` panel, `Ctrl+Shift+Y` start or stop talking. LearnHarness turns
the Tab key off, so Up and Down move between our controls.

## Privacy and costs

There is no server of ours and no telemetry. Your data goes to three places, each only when you use that part:

- **Your model provider**, through LearnHarness. The plugin never sees the provider's key.
  - Board: your request, the marked passage, what is on the board, and goal and anchors of active packs.
  - Context: when a pack is switched on or changed, up to 48,000 characters of its text and notes, once per
    content. After that a profile of about 1,000 tokens goes with every lesson turn, and a search in your notes
    returns passages to the tutor.
  - Byproduct: the new text of the lesson.
- **Your MindsetForest server**, with your key: the words that are searched and the notes that are saved.
- **pypi.org and GitHub**, when you press Prepare, for Python and its packages.

Files that look like passwords or keys are left out by a pattern check. It can miss one: do not point a context at
a folder with secrets. The vault is read-only, except for one file of ours that finds are appended to. The
MindsetForest key lies unencrypted in `data/credentials.json`, readable by your user only.

| Model call | When | Size |
|---|---|---|
| Plan of a picture | a request the board does not remember | about 10,000 tokens in, of which most are the same each time and can come from the provider's cache; a second call if the answer cannot be used |
| New box, Strong model | nothing fits; can be switched off | 1 to 4 calls |
| Profile, note at the side | a pack is switched on or changed; a new lesson | one call each, sometimes a second |
| Byproduct | off until you say what to collect; about 900 characters of new lesson text | one short task, at most 3 finds; pauses while 12 are unread |

## The fence around generated code

A new box is Python written by a language model and run on your computer. Before it runs, its syntax tree is checked
against an allow-list: no imports, no files, processes or network, no underscore names, only the drawing helpers. It
runs in a separate process that gets no keys from the environment, with time limits, and on Linux with a memory
limit (elsewhere the process size is watched). Every box is drawn at the ends of its ranges before it is offered.

This is a fence, not a sandbox. The process has your user's rights, and somebody determined may find a hole. It
is meant to stop a model's mistakes and simple attacks, such as a note that asks for harmful code. If that is
not enough for you, switch off **Make new boxes**: then only the boxes in this package run. Written boxes lie as
readable files in `data/board/boxes/` and can be deleted in the gallery.

## What is not proven

- It was tested on Linux in Chrome, against a LearnHarness source checkout that calls itself 0.9.3. Windows,
  macOS and the desktop app have not been tried.
- All tests use a scripted model. How well a real one picks boxes, writes them, or finds analogies depends on it.
- Dictation uses LearnHarness's own control. It was not tried with a real voice.
- The MindsetForest part was tested against a stand-in written from the server's source.
- Remembered requests match by word stems, not by meaning. Another way of saying it costs one call.

## Development

Design, objectives and contracts are in [DESIGN.md](DESIGN.md), the drawing engine in [engine/README.md](engine/README.md).

```
npm install && npm run sdk          # sdk: the plugin API types, needs LEARNHARNESS_DIR
npm run typecheck && npm test       # BOARD_PYTHON=<python with manimgl> also runs the engine tests
npm run pack                        # dist/ and release/<id>-<version>.zip, checked against the package rules
```

`LEARNHARNESS_DIR` is a LearnHarness checkout that was built once (`npm run plugins:setup && npm run build`).

```
node scripts/dev-app.mjs start --profile /tmp/try      # the real app, a throw-away profile, a scripted model
node tests/e2e.mjs                                     # the whole walk, 3 to 5 minutes, one line per objective
```

`tests/e2e.mjs` installs the packed ZIP, drives the real interface in Chrome with the real engine, and prints
pass or fail with measured numbers for each objective O1 to O16. Licence: AGPL-3.0-only; the font in `engine/fonts`
is under the OFL.

## Po polsku

Wtyczka do LearnHarness. Cztery rzeczy:

- **Tablica**: mówisz, co chcesz zobaczyć, i po chwili masz obraz, a potem animację z manima z suwakami. Dalej
  wystarczy mówić, co zmienić. Tablica składa obrazy z gotowych klocków, pamięta to, co już pokazała, a gdy
  niczego nie ma, pokazuje najbliższy klocek i w tle robi nowy.
- **Kontekst**: włączane paczki z twoim celem, tym, kim chcesz się stać, i tym, co już umiesz (wpisane, z Obsidiana
  albo z MindsetForest). Nauczyciel celuje w twój cel i tłumaczy nowe przez znane, a przy każdej analogii mówi,
  gdzie się łamie.
- **Przy okazji**: w tle zbiera z lekcji to, o co poprosisz: pomysły na filmy, metafory, historie, obrazy do
  pałacu pamięci. Nie przerywa, widać tylko liczbę na przycisku.
- **MindsetForest**: pytania „na podstawie mojego archiwum” w trakcie lekcji.

**Instalacja.** W LearnHarness wejdź w Settings > Community plugins, wyłącz Restricted mode i otwórz folder wtyczek.
Rozpakuj ZIP do `mindsetforest-companion/dist/`, naciśnij Refresh plugins i włącz wtyczkę. Potem otwórz Tablicę i
naciśnij **Przygotuj tablicę**: manim zainstaluje się sam, bez terminala (około 660 MB). Klucz do Archiwum robisz w
MindsetForest, w Settings > Agents, i wklejasz razem z adresem w ustawieniach wtyczki.

**Prywatność.** Dane idą tylko do modelu, którego używasz w LearnHarness, i do twojego MindsetForest. Notatki, które
wyglądają na hasła, są pomijane, ale to tylko wzorzec, więc nie wskazuj folderu z sekretami.

**Uczciwie.** Kod nowych klocków pisze model i działa on na twoim komputerze za ogrodzeniem, które łapie błędy i
proste ataki, ale nie jest pełną izolacją. Możesz to wyłączyć w ustawieniach. Wtyczki nie sprawdzono jeszcze na
Windowsie, z prawdziwym modelem ani z prawdziwym głosem.
