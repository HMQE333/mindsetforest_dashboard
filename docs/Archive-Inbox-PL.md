# Archive / Inbox — wydanie dla Windows 1.7.0

## Jak z tego korzystać

| Sytuacja | Działanie | Co dalej |
| --- | --- | --- |
| Chcę szybko coś zapisać | Alt + Shift + N albo lewy przycisk na ikonie MindsetForest przy zegarze | Wpisz treść. Ctrl + Enter zapisuje, Esc chowa panel. |
| Czytam i zaznaczyłem fragment | Alt + Shift + S | Zapis bez otwierania okna. Jeśli kopiowanie nie zadziała, zobaczysz pustą notatkę lub poprzedni szkic. |
| Zrobiłem wycinek | Win + Shift + S, następnie Alt + Shift + N i Ctrl + V | Sprawdź obraz i zapisz przez Ctrl + Enter. |
| Chcę zrobić zrzut w aplikacji | Alt + Shift + A | Zaznacz prostokąt lub kliknij monitor. Esc anuluje. Przed zapisem obejrzyj podgląd. |
| Udostępniam stronę | Android lub zainstalowana aplikacja webowa w systemie obsługującym udostępnianie | Wybierz MindsetForest. Obsługiwane są tekst i linki. |
| Szukam wpisu | Kliknij „Otwórz” w potwierdzeniu albo przejdź do Archive → Library | Inbox to miejsce wpisywania treści. Library zawiera zapisane notatki. |

Okno Windows wyświetla skróty według konfiguracji. Skrót do zaznaczenia i zrzutu można zmienić w ustawieniach trackera. Skrót panelu określa inbox_hotkey w pliku konfiguracji Windows. W dashboardzie skrót „Archive · Open Inbox” można zmienić w Settings → Keybinds. Rejestracja globalna Windows ma pierwszeństwo przed skrótem strony.

Szkic panelu Windows pozostaje w pamięci, dopóki działa proces. Zamykanie trackera lub instalacja aktualizacji może go usunąć. W razie braku potwierdzenia sprawdź Library przed ponowieniem. Systemowe powiadomienie może zawierać tytuł notatki. Treść schowka nie jest stale monitorowana. Zaznaczenie korzysta z Ctrl+C. Zrzuty są prywatne, ale obejmują wszystko w zaznaczonym obszarze.

## Decyzja o aplikacji

Windows korzysta z istniejącego procesu Pythona i natywnego okna Tk. Zachowuje sesję, aktualizator, mechanizm skrótów i integracje. Nowy panel oddziela krótki zapis od konfiguracji trackera. Wątek interfejsu nie wykonuje transferu sieciowego. Kolejka obsługuje podgląd i potwierdzenia, a zdjęcie jest kodowane po zatwierdzeniu. Nie dodano drugiego procesu Chromium ani osobnego logowania.

## Wdrożenie dla Claude

1. Baza kodu to main 99afddd. Na czystą bazę zastosuj pełną łatkę albo skorzystaj z ZIP. Na bazę z MindsetForest-mobile.patch zastosuj wyłącznie łatkę przyrostową Inbox-only.patch. Nie nakładaj obu.
2. Przeczytaj docs/workspace-reports.md. Przed dystrybucją trackera sprawdź migrację 20261216110000_library_timeblocks.sql, prywatny bucket archive-library-private i polityki dostępu. Nie powtarzaj migracji, jeśli już zastosowana. Nowe zrzuty nie wymagają dodatkowej migracji. Stare publiczne materiały nie są przenoszone.
3. Uruchom pnpm install --frozen-lockfile, pnpm typecheck, pnpm test, pnpm build. Wdróż frontend i funkcję mcp. Zaktualizuj aplikację PWA, w razie potrzeby ponownie ją zainstaluj. Dla statycznej aplikacji webowej udostępniony tekst trafia do adresu zapytania GET, więc nie używaj tej ścieżki do sekretów.
4. W tracker wykonaj instalację zależności z requirements.txt i requirements-dev.txt. Uruchom python -m pytest i skrypt build-exe.ps1 na Windows. Zweryfikuj dist/MindsetForestSetup.exe na koncie testowym przed wydaniem. Workflow tracker-windows.yml publikuje wydanie z main. Nie publikuj przed weryfikacją. Android wymaga osobnego builda i podpisania tą samą konfiguracją co poprzednia wersja.
5. Sprawdź panel przy 100%, 125% i 150% DPI, na dwóch monitorach, z zajętym skrótem, z aktywnym i wstrzymanym śledzeniem oraz przy wyciszonych toastach. Potwierdź, że brak zaznaczenia nie zapisuje starego schowka. Przetestuj awarię po wysyłce obrazu, otwieranie wpisu po zalogowaniu i odmowę pobrania obrazu z innego konta.
6. W dashboardzie sprawdź istniejący szkic, udostępnienie linku podanego jako tekst i URL, dwie przesyłki, tryb offline i ponowienie. Wersja webowa przechowuje niedokończone udostępnienia w bieżącej karcie. Android zachowuje dotychczasową kolejkę. Przy błędzie po zatwierdzeniu przez serwer ponowienie może utworzyć duplikat. Natywne „Udostępnij” Windows nie jest rejestrowane przez instalator. W Windows użyj skrótów albo kompatybilnej PWA.
