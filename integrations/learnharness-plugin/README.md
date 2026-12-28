# MindsetForest Companion

A community plugin for [LearnHarness](https://github.com/amosblomqvist/learnharness) 0.9.3 or newer.
It adds one button to the top bar of a lesson and one page called **Board**. [Po polsku](#po-polsku) below.

## What it does

**Board.** Say or type what you want to see: "how insulin keeps blood sugar steady". A picture drawn by
[manim](https://github.com/3b1b/manim), the tool behind 3Blue1Brown, appears first, then its animation, with sliders
that redraw it while you drag; light pages get light pictures. "What if it reacts twice as late?" changes the same
picture; **Undo** and **Compare with before** are one click away. **Bigger** widens the panel, so a large picture with
its sliders stands beside the lesson and covers none of it. The board thinks in boxes: 91 ready animations whose words
and numbers can be anything. A model picks the box, or a chain of up to three, and dresses it as your subject. The
program computes what the picture really shows, and while you already look at it, the model looks at the finished picture
too, reads the words beside it, and corrects what does not fit: a sentence, a number, or the choice of picture. Sizes that are only made up are drawn as
a sketch, without numbers. Two sides of a comparison share one scale, or say that they do not. A thing whose name is a color is drawn in that color. What it has shown once it remembers, and draws again without a model. When nothing fits you get the nearest box now, while a new one is written and looked at,
from its first moment to its last. If everything in it could be confirmed, it takes the place of the old one by itself, and one Undo brings that back. The answer beside it stays; only the sentence that says what to look at changes with the picture. Otherwise
the new one is only offered: one click shows it, and a line says why it did not come by itself (it denies the answer, something in it is in doubt, or your picture is just as good). It is only offered as well when you have already moved a slider or rated the picture, and
when your model takes no images. The tutor can
use the board too, and the picture then stands in the lesson.

**Context.** Packs you switch on and off: what you are after, who you want to become, what you already know well.
Typed by hand, read from an Obsidian folder, or taken from MindsetForest. While a pack is on, the tutor aims
examples at your goal and explains new things through what you hold, and has to say where the likeness breaks.
Switched on inside a lesson, it writes a short note: why this subject matters for you, and a few analogies.

**Byproduct.** Say what is useful to you: video ideas, metaphors, stories, anecdotes, memory-palace images,
mnemonics, questions, or your own words. A background worker collects it from the lesson you are having anyway. It
never interrupts: no message, no sound, one number on one button. Each find quotes the passage it came from and can
go to Obsidian or to your Archive. Under a memory palace or a mnemonic stands what each part means, in the lesson's own
sentences, so a memorable picture does not teach you something wrong.

**MindsetForest.** "Based on my archive, what do I know about habits?" The tutor searches your Archive, reads
notes, and saves one when you ask for it.

Everything of ours is in Polish and English. The app around it is in English.

## Install

1. Get `mindsetforest-companion-<version>.zip`. There is no release yet: take it from the newest green run of
   [the plugin's checks](https://github.com/HMQE333/mindsetforest_dashboard/actions/workflows/learnharness-plugin.yml),
   under **Artifacts** (GitHub asks you to sign in), or make it with `npm run pack`.
2. In LearnHarness open **Settings > Community plugins**, leave Restricted mode, and press the folder button next to
   **Installed plugins**. In a browser, open `plugins/` in your LearnHarness data folder.
3. Unpack the ZIP there into `mindsetforest-companion/dist/`, so that `mindsetforest-companion/dist/manifest.json`
   exists.
4. Press **Refresh plugins** and switch it on.

**Extra packs.** Somebody may add more boxes under a licence of their own, each pack a folder in `engine/packs/`. They stand on the shelf after ours, and
beside each of their pictures and cards you read whose work it is and under which licence. This repository and its downloads hold none.
`npm run pack -- --personal` makes a second ZIP with the packs you have. If their licence is non-commercial, that ZIP is for yourself: do not pass it on or
publish it. Updating with the ordinary ZIP takes those boxes away; saved boards keep them by name and draw again once the personal ZIP is back.

For a newer version replace `dist/` and restart LearnHarness. `data/` next to it holds everything of yours.

## Set up

| For | Do this |
|---|---|
| Anything that thinks | Have a model in the app's Settings. The plugin uses your Strong model to plan pictures and to write new boxes, and your Cheap one for contexts and finds. If you would rather have pictures **faster and cheaper**, choose that in the plugin's settings under Models. Each use can also get its own model there. |
| Speaking to the board | LearnHarness itself turns speech into text. Press **Speak** once: if it is not set up yet, the board says so and a button opens **Settings > Providers** at Dictation. Choose **Parakeet (on-device)** and press Download: free, local, and it recognises Polish by itself. Other engines need a key and the right Dictation language. |
| Board | Open the board and press **Prepare the board**. It installs manim into the plugin's own folder: no terminal, no LaTeX, no ffmpeg. It takes 350 to 650 MB on disk; have 2 GB free while it installs. |
| Obsidian | Paste or pick the vault folder in a context. To save finds, choose the vault in the plugin's settings. |
| MindsetForest | In MindsetForest open **Settings > Agents (MCP)**, copy the server address, make a key, and paste both into the plugin's settings (one paste that holds both is fine too). Give it `read`, and `notes` if it may save. |

The board needs 64-bit Windows, macOS or x64 Linux with OpenGL 3.3; software rendering is enough. A Windows computer
that has none (an old graphics card, a virtual machine) gets a second button, **Draw without the graphics card**. There
are no ready-made packages for Linux on ARM. Without the engine, a key or a vault the rest keeps working, and each
part says what it is missing.

Shortcuts: `Ctrl+Shift+O` board, `Ctrl+Shift+K` panel, `Ctrl+Shift+Y` start talking; it stops when you go quiet, or
when you press again. Short sentences work as buttons and cost nothing: "slower", "again", "undo", "compare", "bigger", "full
screen", "good picture": whatever stands on a button of the picture can be said. LearnHarness turns
the Tab key off, so Up and Down move between our controls.

## Privacy and costs

There is no server of ours and no telemetry. Your data goes to three places, each only when you use that part:

- **Your model provider**, through LearnHarness. The plugin never sees the provider's key.
  - Board: your request, the marked passage, what is on the board with the requests it was made for, what the picture shows in numbers, images of what the board drew, and goal and anchors of active packs.
  - Context: when a pack is switched on or changed, up to 48,000 characters of its text and notes, once per
    content. After that a profile of about 1,000 tokens goes with every lesson turn, and a search in your notes
    returns passages to the tutor.
  - Byproduct: the new text of the lesson.
- **Your MindsetForest server**, with your key: the words that are searched and the notes that are saved.
- **pypi.org and GitHub**, when you press Prepare, for Python and its packages. On a Windows computer without
  OpenGL 3.3 the board offers to fetch Mesa from GitHub too (67 MB), only when you press that button.

Files that look like passwords or keys are left out by a pattern check. It can miss one: do not point a context at
a folder with secrets. The vault is read-only, except for one file of ours that finds are appended to. The
MindsetForest key lies unencrypted in `data/credentials.json`, readable by your user only.

| Model call | When | Size |
|---|---|---|
| Plan of a picture, Strong model (Cheap when you choose "Faster and cheaper") | a request the board does not remember; you wait for it, with a strong model perhaps half a minute | about 10,500 tokens in (12,000 with an extra pack), 1,000 out. Nearly all of what goes in is the same each time and can come from the provider's cache; the first request of a sitting has to read it all, and not every provider has a cache; a second call if the answer cannot be used. The page's own three examples cost nothing |
| Second plan, Strong model | only when another model plans your pictures and its picture half fits, with words in frames or made-up amounts; it takes the place while you look | the same once more |
| Looking at the picture, by the model that planned it | beside every new or changed picture, after its film is ready; the picture is on the board before, and you do not wait | about 3,000 tokens of words in, and for a model that takes images one image per picture (about 1400 x 850 pixels, 60 to 170 kB, mostly 1,000 to 2,000 tokens); 400 to 500 out. Once more when it changed the picture or when a repair could not be made, and at most three short questions. A model that takes no images reads only the words and numbers |
| New box, Strong model | nothing fits, at most 5 a day by itself; can be switched off | usually five calls: its order is read against the words of the board, then it is written, looked at, held against its numbers, and both boards are looked at before it takes a place; at most twenty-three, when nearly every try fails. A look sends two images of up to 300 kB (the wide and the narrow view), the last one the new picture and the old ones, up to five images |
| Profile, note at the side | a pack is switched on or changed; a new lesson | one call each, sometimes a second |
| Byproduct | off until you say what to collect; after about 3,000 characters of new lesson text and 5 minutes, or a pause of 3 minutes with at least 900 | one call, sometimes a second, at most 3 finds; the panel shows what an hour costs; pauses while 12 are unread |

## The fence around generated code

A new box is Python written by a language model and run on your computer. Before it runs, its syntax tree is checked
against an allow-list: no imports, no files, processes or network, no underscore names, only the drawing helpers. It
runs in a separate process that gets no keys from the environment, with time limits, and on Linux with a memory
limit (elsewhere the process size is watched). Every box is drawn at the ends of its ranges before it is offered,
and the program measures whether its parts really touch, move or fit as its author says they do.

This is a fence, not a sandbox. The process has your user's rights, and somebody determined may find a hole. It
is meant to stop a model's mistakes and simple attacks, such as a note that asks for harmful code. If that is
not enough for you, switch off **Make new boxes**: then only the boxes in this package run. Written boxes lie as
readable files in `data/board/boxes/` and can be deleted in the gallery.

## What is not proven

- It was tested in Chrome, against a LearnHarness source checkout that calls itself 0.9.3: on Linux, and on Windows
  and macOS only on build machines without a person in front of them. The desktop app has not been tried.
- All tests in the app use a scripted model. How well a real one picks boxes, writes them, or finds analogies depends on it.
- Dictation uses LearnHarness's own control. It was tried with a recorded tone and a stand-in for speech recognition,
  not with a real voice. "Stop when I go quiet" reads the level meter the app draws, so it depends on that drawing.
- **Bigger** pulls the edge of the app's own side panel. If a later LearnHarness changes that panel, or there is no
  room beside the lesson, the button opens the full screen instead.
- The MindsetForest part was tested against a stand-in written from the server's source.
- The look at the finished picture catches contradictions, not everything: a picture can be true and still not be the best one for
  your question. How often it helps depends on the model, and no real one has been tried with it yet. When it does not answer in time, the picture stays as it was planned.
- What the program measures about a new box is what its author declared about it. A box that declares too little can still be drawn wrong; then only the model's look at it can tell.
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
node tests/e2e.mjs                                     # the whole walk, 6 to 9 minutes, one line per objective
```

`tests/e2e.mjs` installs the packed ZIP, drives the real interface in Chrome with the real engine, and prints
pass or fail with measured numbers for each objective O1 to O19. Licence: AGPL-3.0-only; the font in `engine/fonts`
is under the OFL, and the coastlines in `engine/coast.json` are from Natural Earth (public domain).
Four MIT works lent their computing to six boxes; their notices are in `engine/THIRD_PARTY.md` and go along in the ZIP.
`node tests/e2e.mjs --personal` walks the personal ZIP, its extra boxes and their credits.

## Po polsku

Wtyczka do LearnHarness. Cztery rzeczy:

- **Tablica**: mówisz, co chcesz zobaczyć, i po chwili masz obraz, a potem animację z manima z suwakami. Dalej
  wystarczy mówić, co zmienić; każdą zmianę można cofnąć albo porównać z poprzednim obrazem. „Powiększ”
  poszerza panel: duży obraz z suwakami stoi obok lekcji i niczego nie zasłania. Tablica składa obrazy z 91 gotowych klocków, pamięta to,
  co już pokazała, a gdy nic nie pasuje, pokazuje najbliższy klocek i w tle robi nowy. Gdy wszystko w nowym udało się potwierdzić, sam zajmuje jego miejsce,
  a „Cofnij” przywraca poprzedni. Gdy coś budzi wątpliwość, nowy obraz jest tylko propozycją: jedno kliknięcie go pokazuje. Gdy już patrzysz na obraz, model też go ogląda, porównuje z podpisami i z liczbami,
  które policzył program, i poprawia to, co się nie zgadza. Gdy wielkości są tylko wymyślone dla przykładu, powstaje szkic bez liczb. Na jasnej stronie obrazy też są jasne.
- **Kontekst**: włączane paczki z twoim celem, tym, kim chcesz się stać, i tym, co już umiesz (wpisane, z Obsidiana
  albo z MindsetForest). Nauczyciel celuje w twój cel i tłumaczy nowe przez znane, a przy każdej analogii mówi,
  gdzie się łamie.
- **Przy okazji**: w tle zbiera z lekcji to, o co poprosisz: pomysły na filmy, metafory, historie, obrazy do
  pałacu pamięci. Nie przerywa, widać tylko liczbę na przycisku. Pod obrazem do zapamiętania stoi, co znaczy każda jego część,
  zdaniami z lekcji.
- **MindsetForest**: pytania „na podstawie mojego archiwum” w trakcie lekcji.

### Instalacja na Windowsie, krok po kroku

Nie potrzebujesz terminala ani Pythona. Zajmie to kilka minut, najdłużej trwa pobieranie w kroku 6.

1. **LearnHarness.** Pobierz go z [learnharness.ai](https://learnharness.ai) i zainstaluj. Jeśli Windows ostrzeże, że nie zna
   wydawcy, kliknij „Więcej informacji”, a potem „Uruchom mimo to”. W programie wejdź w **Settings > Providers**, podłącz
   swój model, a w ustawieniach wybierz modele Strong i Cheap.
2. **Plik wtyczki.** Potrzebujesz pliku `mindsetforest-companion-0.1.0.zip`. Jest na
   [tej stronie](https://github.com/HMQE333/mindsetforest_dashboard/actions/workflows/learnharness-plugin.yml): zaloguj się
   na GitHubie, kliknij najwyższą pozycję z zielonym znaczkiem i na dole, pod **Artifacts**, kliknij nazwę pliku.
3. **Folder wtyczek.** W LearnHarness wejdź w **Settings > Community plugins**, wyłącz **Restricted mode** i kliknij ikonę
   folderu obok napisu **Installed plugins**. Otworzy się zwykły folder Windowsa.
4. **Rozpakowanie.** Utwórz w nim folder `mindsetforest-companion`, a w środku folder `dist`. Kliknij ZIP prawym przyciskiem,
   wybierz „Wyodrębnij wszystkie” i wskaż ten folder `dist`. Dobrze jest wtedy, gdy plik `manifest.json` leży od razu w `dist`,
   a nie w kolejnym folderze.
5. **Włączenie.** Wróć do LearnHarness, kliknij **Refresh plugins** (okrągła strzałka) i włącz **MindsetForest Companion**.
6. **Tablica.** Otwórz lekcję, kliknij nowy przycisk wtyczki na górnym pasku i naciśnij **Przygotuj tablicę**. Wszystko pobierze się samo
   (na dysku zajmie około 600 MB, na czas instalacji miej 2 GB wolnego). Jeśli karta graficzna jest za stara, pojawi się drugi przycisk, **Rysuj bez karty
   graficznej**: naciśnij go.
7. **Archiwum, jeśli chcesz.** W MindsetForest wejdź w **Settings > Agents (MCP)**, skopiuj adres serwera, zrób klucz i wklej
   jedno i drugie w ustawieniach wtyczki.

Nowsza wersja: zamknij LearnHarness, usuń zawartość folderu `dist`, rozpakuj tam nowy ZIP i uruchom program. Folderu `data` obok
nie ruszaj, są w nim twoje obrazy i konteksty. Na Macu robi się to tak samo.

**Dodatkowe klocki.** Do wtyczki można dołożyć paczkę klocków, która ma własną licencję. Pod każdym takim obrazem i na każdej takiej karcie stoi,
czyja to praca i na jakiej licencji. Zwykły ZIP nie ma żadnej paczki; ZIP z dopiskiem `-personal` ma i jest tylko dla ciebie: jeśli licencja paczki
nie pozwala na użytek komercyjny, nie publikuj go i nikomu nie przekazuj. Instaluje się go tak samo. Gdy zainstalujesz potem zwykły ZIP, te klocki
znikną, a zapisane obrazy, które z nich korzystają, narysują się znowu dopiero po powrocie do osobistego.

**Mówienie.** Mowę na tekst zamienia sam LearnHarness. Naciśnij **Mów** na tablicy: jeśli dyktowanie nie jest włączone,
przycisk otworzy właściwe miejsce w ustawieniach. Wybierz Parakeet (on-device) i naciśnij Download. Jest za darmo, działa
na tym komputerze i sam rozpoznaje polski. Potem wystarczy nacisnąć raz, powiedzieć i zamilknąć.

**Przydatne zdania.** „Wolniej”, „jeszcze raz”, „cofnij”, „porównaj”, „powiększ”, „pełny ekran”, „dobry obraz” i „pokaż inaczej” działają
jak przyciski. Wszystkie poza ostatnim nic nie kosztują. Gdy model długo myśli, kwadrat w polu pytania go zatrzymuje, a obraz zostaje.

**Koszty.** Nowy obraz to zwykle dwa zapytania do modelu Strong: jedno układa obraz, drugie, krótkie, ogląda gotowy obraz i sprawdza podpisy, a Ty już go widzisz.
Z tym drugim idzie do modelu po jednym zrzucie każdego obrazu. Jeśli model nie przyjmuje obrazów, sprawdza same słowa i liczby.
Na pierwsze czekasz czasem pół minuty. Jeśli wolisz szybciej i taniej, wybierz to w ustawieniach wtyczki, w części Modele: wtedy
układa je model Cheap, a Strong pomaga tylko wtedy, gdy obraz pasuje do pytania w połowie. Kontekstami i znaleziskami zajmuje się model Cheap.
Gdy nic nie pasuje dokładnie, powstaje nowy obraz: to zwykle pięć zapytań, a gdy prawie każda próba się nie uda, najwyżej dwadzieścia trzy. Jeśli wszystko w nim się zgadza, sam zajmuje miejsce tego obrazu,
który miał zastąpić. Odpowiedź obok zostaje, a zmienia się tylko zdanie, które mówi, na co patrzeć. W innych przypadkach dostaniesz propozycję i jedno zdanie, dlaczego obraz nie pojawił się sam: przeczy odpowiedzi, coś w nim budzi wątpliwość albo obecny jest równie dobry.
Propozycję dostaniesz też wtedy, gdy ruszyłeś już suwak albo oceniłeś obraz, a także wtedy, gdy model nie przyjmuje obrazów. Można to wyłączyć w ustawieniach.
Obraz pokazany wcześniej i trzy przykłady z pustej tablicy nie kosztują nic. Zbieranie „przy
okazji” jest wyłączone, dopóki nie napiszesz, czego szukać; panel pokazuje wtedy, ile kosztuje godzina.

**Prywatność.** Dane, w tym zrzuty narysowanych obrazów, idą tylko do modelu, którego używasz w LearnHarness, i do twojego MindsetForest. Notatki, które
wyglądają na hasła, są pomijane, ale to tylko wzorzec, więc nie wskazuj folderu z sekretami.

**Uczciwie.** Kod nowych klocków pisze model i działa on na twoim komputerze za ogrodzeniem, które łapie błędy i
proste ataki, ale nie jest pełną izolacją. Możesz to wyłączyć w ustawieniach. Na Windowsie i macOS wtyczkę
sprawdzały tylko automaty, a nigdzie nie sprawdzono jej z prawdziwym modelem ani z prawdziwym głosem.
