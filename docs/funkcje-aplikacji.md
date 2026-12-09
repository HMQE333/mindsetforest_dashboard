# MindsetForest – opis aplikacji i wszystkich funkcji

**MindsetForest („Your Life. Your Quest.”)** to grywalizowana aplikacja do prowadzenia życia i produktywności. Działa w przeglądarce pod adresem www.hmqe.org. Ma też aplikację na telefon i program śledzący czas na komputerze. Jeden użytkownik (właściciel) używa jej codziennie do misji, nawyków, notatek, czytania, zdrowia, finansów i planowania. Wiele funkcji korzysta z AI.

**Technologia:** React 18 + Vite + TypeScript, Tailwind/shadcn. Backend to Supabase (Postgres, logowanie, pliki, edge functions). AI działa przez OpenRouter (domyślnie Gemini 2.5 Flash), a embeddingi przez OpenAI. Hosting: Vercel.

Moduły włącza się i wyłącza w Ustawieniach → Modules.

---

## 1. Home – misje dnia (główny ekran)
- Codzienne **misje** pogrupowane w kategorie (np. Ciało, Umysł, Praca). Każda kategoria to kafelek z listą misji.
- Odhaczenie misji daje **XP**. XP buduje poziomy, serie dni (streak) i „zaangażowanie” kategorii.
- Misje mogą mieć **ilość**: zamiast samego odhaczenia wpisuje się wartość, np. minuty albo strony.
- Misję można powiązać z **metryką w Stats** albo z **książką**. Wpis trafia wtedy automatycznie we właściwe miejsce, bez podwójnego XP.
- **Timer misji** (start / pauza / koniec) pamięta kawałki czasu i podpowiada typową liczbę minut.
- **Presety misji**: gotowe zestawy misji do wczytania.
- Odkładanie misji na później i dodawanie misji jednorazowych.
- AI proponuje misje na dziś (**ai-mission-suggest**) na podstawie kontekstu użytkownika, historii, kalendarza i danych z zegarka.
- Nad kategoriami widać **aktywny krok każdej ścieżki** (z modułu Paths). Można go odhaczyć od razu.
- Wybór animacji nagrody: Burst, Banner, Fireworks albo brak.
- **Onboarding** przy pierwszym logowaniu: wybór kategorii i misji.

## 2. Stats (Tracker) – metryki i nawyki
- Własne **metryki**, np. sen, kroki, woda, nauka. Wpisy dzienne mają wartości.
- Karty metryk z mini-wykresami, kalendarz wpisów, ostatnie wpisy, szczegółowe statystyki.
- **Osiągnięcia i kamienie milowe** oraz XP za wpisy.
- Tryb „watch” (widok na zegarek/ekran).
- **Computer Time**: program na komputer i aplikacja na telefon zapisują, ile czasu spędza się w aplikacjach.
  - Widoki: oś czasu, tydzień, cała historia, foldery aplikacji.
  - **Triage**: AI klasyfikuje aplikacje jako produktywne albo rozpraszające.
  - Ustawienia prywatności.

## 3. Paths – ścieżki (cele podzielone na kroki)
- **Ścieżka** to nazwany cel. **Krok** robi się raz albo powtarza przez N różnych dni.
- Aktywny krok to pierwszy niedokończony. Powtórzenia liczą się per dzień kalendarzowy.
- **COMMIT**: przy tworzeniu ścieżki zapisuje się jedną linię „diagnozy”, czyli główne ograniczenie, które blokuje cel. AI ją podpowiada.
- **SCORE**: po ukończeniu ścieżki aplikacja pyta, czy diagnoza była trafna. Liczy się trafność diagnoz, a wcześniejsze pomyłki trafiają do kontekstu AI.
- **SELECT**: gdy krok stoi 7 dni, karta pyta „co stoi na przeszkodzie?”. Stała tabela odpowiedzi (bez AI) proponuje jedno z: zmniejszyć krok, poprawić diagnozę, poszukać informacji, odłożyć („zły moment” = 2 tygodnie spokoju) albo świadomie przerwać.
- **Historia planu**: każda zmiana zapisuje poprzednią wersję i powód zmiany. Przywrócenie to jedno kliknięcie. Kroki z zalogowanymi dniami nigdy nie są kasowane.
- AI układa ścieżki i kroki (**ai-path-suggest**).

## 4. Planning – tablica planowania
- Drzewo / mapa węzłów (mind-board z mapą projektu).
- Każdy węzeł to **Krok** (do zrobienia) albo **Pytanie** (czeka na jednolinijkową odpowiedź).
- Pytanie może mieć **przypuszczenie** zapisane przed pracą. Po rozstrzygnięciu ocenia się je jako trafne / nietrafne / nieznane.
- Rodzaj węzła wynika ze składni tekstu, np. `X?`, `X? ~ przypuszczenie`, `X? = odpowiedź`, `= reguła`, `> notatka`.
- Węzły z „frontu” (gotowe do zrobienia) można wysłać na Home przez **Add to Home**.
- AI może dodawać pytania, ale nie wymyśla odpowiedzi ani przypuszczeń.
- **Projects**: własne zakresy projektów do skupionej pracy.

## 5. Archive – baza wiedzy (notatki, linki, obrazy, pliki)
- **Bloki notatek** z tagami, folderami tagów, kolorami i opcjonalnymi filarami (pillars, wyłączane w ustawieniach).
- **Inbox / szybkie dodawanie**: tekst, zdjęcie z aparatu albo dowolny plik do 25 MB. Działa też udostępnianie z telefonu (share target).
- **Linki społecznościowe**: YouTube, TikTok, Instagram, Facebook (też linki share). Pobierana jest transkrypcja / streszczenie filmu (**social-transcript**, **ai-video-summary**, **ai-transcribe**).
- **Pinterest**: zapisuje obrazek pinu do własnego magazynu, razem z tytułem i linkiem.
- Podgląd linków (**link-preview**).
- **Obrazy**: AI opisuje, co jest na zdjęciu, i odczytuje tekst z obrazka (**ai-image-analyze**, **ai-image-text**). Wyciąga też kolory. Każde zdjęcie ma swój embedding.
- **Wyszukiwanie hybrydowe**: słowa plus wyszukiwanie semantyczne („Podobne znaczeniowo”, embeddingi OpenAI). Przełączniki: dokładne słowa, obrazy włącz/wyłącz, tagi.
- Widoki: lista, mozaika, foldery. Do tego sortowanie, panel filtrów z aktywnymi chipami i filtr „tylko linki”.
- AI dla notatek: porządkowanie (clean), rozwinięcie (expand), przetworzenie (process), operacje na wielu notatkach (multi), podpowiedzi tagów.
- **Porządkowanie tagów** (Tidy tags): wykrywa podobne tagi, scala je z możliwością cofnięcia i pamięta decyzje „to nie to samo”. AI dodaje synonimy.
- **Digest / przegląd**: przypomina notatki warte ponownego przeczytania (pomija same linki i same obrazy).
- Czytnik i podgląd notatki (peek).
- Import z **Obsidiana**. Skaner wrażliwych danych (ostrzega przed hasłami w notatkach).
- **Forest**: publikowanie notatek („nasion”) dla znajomych, wyszukiwanie w Forest, zapisywanie cudzych nasion.

## 6. Library – książki i czytanie
- Lista książek ze statusem, notatkami i ocenami. Do książek można dodać pliki PDF.
- Sesje czytania, log stron i szacowanie tempa czytania.
- AI podpowiada kolejne książki (**ai-book-suggest**).
- Pobieranie wszystkich PDF-ów jako jednego ZIP.
- Udostępnianie biblioteki publicznym linkiem (strona SharedLibrary).

## 7. Oracle & Rewards – nagrody za XP
- Użytkownik „poświęca” zdobyte XP na prawdziwe nagrody, które sam zdefiniował (karty nagród, klejnot Oracle).

## 8. Cooking Studio – gotowanie
- Dziennik przepisów. AI przetwarza przepis z tekstu lub linku (**ai-recipe-process**).
- Planer posiłków.
- **Prep boxes**: pojemniki z przygotowanymi składnikami.
- **Tryb gotowania** krok po kroku, z blokadą wygaszania ekranu (Wake Lock).

## 9. Finance – finanse
- Przychody, wydatki i kategorie, z przeglądem i wykresami.
- Subskrypcje i pożyczki.
- Import wyciągów z pomocą AI (**ai-finance-import**).

## 10. Health – zdrowie
- Parametry życiowe i badania krwi. AI wyciąga wyniki z PDF/zdjęcia badania (**ai-health-extract**).
- Kwartalne check-iny zdrowia z oceną.
- Dane z zegarka: import z Garmin, integracja z **Intervals.icu**, import tygodniowy.
- Pierścień **Readiness** z podsumowaniem. „Drzewo zdrowia” jako widget.

## 11. Breathing – oddychanie
- Prowadzone ćwiczenia oddechowe z animacją „Vessel of Air”.

## 12. Calendar – kalendarz
- Kalendarz miesięczny z wydarzeniami, tagami i filtrami.
- **Przypomnienia**, także powtarzające się (serie generowane 35 dni do przodu).

## 13. Review – przeglądy
- Przegląd dzienny i miesięczny. AI podsumowuje dzień i miesiąc (**ai-review**).
- **Monthly Focus**: cele na miesiąc, ustawiane w przeglądzie miesięcznym, pokazywane w przeglądach dziennych i w skrzynce 🔔.
- **Skrzynka 🔔 (InboxBell)**: powiadomienia, przypomnienia, fokus miesiąca.

## 14. Asystent AI (czat)
- Czat z AI (**ai-assistant-chat**), który zna kontekst użytkownika: misje, ścieżki, plan, Stats, kalendarz.
- Wykonuje akcje w aplikacji, m.in.:
  - dodaje misje i przypomnienia,
  - zapisuje wartości do Stats (z każdej sekcji),
  - odhacza misje,
  - przebudowuje ścieżki (`revise_path`) z możliwością cofnięcia jednym kliknięciem.
- Tryb głosowy: transkrypcja mowy i czytanie odpowiedzi na głos (**ai-tts**).
- Dzielenie zadania na mniejsze (**ai-split-task**).

## 15. Znajomi (Friends / Forest)
- Dodawanie znajomych i panel znajomych.
- Wspólny „las”: publikowanie i przeglądanie nasion-notatek, skrzynka Forest.

## 16. Ustawienia
- Włączanie i wyłączanie modułów.
- **AI Context**: trzy półki wiedzy o użytkowniku, które AI czyta przy planowaniu:
  - **notes**: stałe fakty, na dekady,
  - **lenses**: jak użytkownik myśli, na lata,
  - **season**: co jest prawdą teraz, na tygodnie.
  Przy sprzeczności półka „season” rozstrzyga bieżący przypadek, a wolniejsze półki opisują osobę.
- Motywy wyglądu, dźwięki interfejsu, skróty klawiszowe, awatar.
- Filary w Archive (włącz/wyłącz).

## 17. Inne
- Logowanie e-mailem (Supabase Auth, z potwierdzeniem maila).
- Przy wygasłej sesji aplikacja sama ją odświeża, a jeśli się nie da, pokazuje ekran logowania.
- Działa na telefonie (PWA, przyciski aparatu i załączników).
- Kontekst dla AI przy planowaniu (`planner.ts`), wspólny dla funkcji planujących: notatki użytkownika, postęp dnia, 14 dni historii, pomijane zadania, aktywne ścieżki, otwarte i rozstrzygnięte pytania z planu, kalendarz, dane z zegarka, przyjęte i odrzucone propozycje AI.
