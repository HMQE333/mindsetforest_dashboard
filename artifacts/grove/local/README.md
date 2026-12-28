# Grove na Twoim komputerze

Twoje Archiwum z MindsetForest jako tablica: te same notatki i ta sama baza, kopia na dysku, działa też bez internetu.

## Uruchomienie

1. Potrzebny jest Node.js 22.13 lub nowszy (nodejs.org).
2. Rozpakuj folder w stałe miejsce, np. `C:\Grove`.
3. Windows: kliknij dwa razy `Grove.cmd`. Mac i Linux: `./grove.sh`.
4. Otworzy się przeglądarka. Zaloguj się kontem MindsetForest.

Pierwszy raz w danej przeglądarce otwórz tablicę przez `Grove.cmd`, nie przez wpisanie adresu: dopiero to ją wpuszcza. Potem działa też zakładka http://127.0.0.1:4747.

Zostaw okno otwarte, gdy używasz tablicy. Kopia notatek i obrazów jest w folderze `Grove` w Twoim katalogu domowym. Nie jest zaszyfrowana, więc chroni ją tylko hasło do komputera. Wylogowanie usuwa ją z dysku.

## Agenci

Ustawienia (zębatka) pokazują gotową komendę dla Claude Code i wpis dla innych agentów. Agent może szukać, oglądać obrazy, kopiować je do projektu i zapisywać nowe rzeczy. Te narzędzia nie kasują ani nie zmieniają Twoich tekstów i pomijają notatki, które wyglądają na zawierające hasło. Agent, któremu pozwalasz uruchamiać polecenia na komputerze, może jednak sam otworzyć pliki kopii. To, co zrobił, widać w Ustawieniach i można cofnąć.

Folder `skill/grove` możesz skopiować do `~/.claude/skills/`, wtedy Claude Code sam wie, kiedy sięgnąć po tablicę.

## Własne AI do obrazów (opcjonalne)

Ustawienia → Own picture AI → Turn on. Pobiera raz około 900 MB. Potem obrazy, także prywatne zrzuty ekranu, znajdujesz po tym, jak wyglądają, po polsku i angielsku, a nic nie wychodzi z komputera.
