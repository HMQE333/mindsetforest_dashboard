# Stats dla MindsetForest

Pakiet zawiera wyłącznie poprawkę Stats. Stats.patch zawiera kod, ten dokument i migrację. Zrzuty z Chrome pokazują izolowany komponent na przykładowych danych, bez sesji Supabase. Nie kopiuj zrzutów do aplikacji.

## Wdrożenie dla Claude’a

1. Zacznij w głównym katalogu repo na osobnej gałęzi. Zachowaj wcześniejsze zmiany dashboardu. Użyj git apply --check /ścieżka/Stats.patch, następnie git apply /ścieżka/Stats.patch. Przy konflikcie połącz ręcznie tylko odpowiednie fragmenty. Nie zastępuj całych plików asystenta starszymi wersjami.
2. Sprawdź listę istniejących migracji i projekt docelowy. Wykonaj raz supabase/migrations/20261217090000_stats_notes.sql w środowisku testowym, później w docelowym przed publikacją aplikacji. Jeśli istnieje nowsza migracja, nadaj tej następny wolny znacznik czasu przed zastosowaniem. Nie uruchamiaj automatycznie pozostałych zaległych migracji. Klucze administracyjne pozostają poza Vite i repozytorium.
3. Uruchom pnpm install --frozen-lockfile, pnpm --filter @workspace/app typecheck, pnpm --filter @workspace/app test i pnpm --filter @workspace/app build. Zweryfikuj poniższe scenariusze przed publikacją. Do wycofania kodu użyj git apply -R Stats.patch na niezmienionej wersji lub cofnij odpowiedni commit. Zachowaj historię migracji i obie tabele z danymi.
4. Przetestuj RLS z dwoma kontami. Konto B nie może odczytywać ani aktualizować notatek i reguł konta A. Sprawdź równoczesną edycję z dwóch okien. Konflikt wersji powinien wymagać ponowienia po odświeżeniu.

## Jak korzystać

- Powiedz lub napisz asystentowi „Wczoraj uczyłem się biologii 45 minut i przeczytałem 20 stron”. Przed potwierdzeniem sprawdź dzień, obie wartości i tryb liczenia. Po zatwierdzeniu Stats zapisuje całą wiadomość lub transkrypcję. Nie podawaj w niej sekretów. Jeden zapis obejmuje jeden dzień i maksymalnie 24 różne pomiary. Dzień zmienia się o 04.00 lokalnie.
- W Journal wybierz etykietę pomiaru. Only this measurement zmienia przypisanie pojedynczej wartości. All past & future przekierowuje nazwę we wszystkich okresach, również dla kolejnych wpisów. W Organize wybierz Unlink, aby cofnąć regułę. Odrębnych ręcznych przeniesień to nie cofa. Przycisk Undo cofa ostatnią korektę do czasu kolejnej zmiany lub zamknięcia widoku.
- Scalanie wymaga zgodnych jednostek i sposobu liczenia. Godziny są zamieniane na minuty, litry na ml. Wybierz istniejącą grupę z pomiarami. Nową nazwę można nadać przez korektę pomiaru. Łączenie grupy z już podpiętymi nazwami wymaga ich wcześniejszego odłączenia. Cel i przypięcie grupy źródłowej wracają po rozłączeniu.
- Przykład kontroli. 1 godzina nauki i 45 minut biologii po połączeniu dają 1 h 45 min. 20 stron pozostaje osobno. Sprawdź wpis kolejnego dnia, rozłączenie i brak dodatkowego XP. Wspólna data nie oznacza duplikatu. Identyczna wiadomość w tym samym dniu jest blokowana po normalizacji odstępów i wielkości liter. Drugą identyczną sesję oznacz godziną. Parafrazy nie są automatycznie usuwane.
- Korekta daty dotyczy całej notatki. Korekta wartości nie zmienia oryginalnego tekstu. Trash usuwa całą notatkę z obliczeń do czasu przywrócenia. Kosz nie opróżnia się automatycznie.
- Average liczy średnią pomiarów, last używa dnia i czasu zapisu, max wybiera rekord, count liczy wystąpienia. Brak danych nie jest zerem. Seria uwzględnia dni z dodatnim pomiarem, może kończyć się wczoraj. Słupki pokazują wielkości bezwzględne, wartości ujemne są pomarańczowe. Cel dzienny jest dolnym progiem.
- Widok Classic i zegarek nadal korzystają z tracker_entries. Klasyczne karty i ich XP nie są modyfikowane przez notatki ani scalanie. Nowy widok czyta też klasyczne pomiary. Asystent w zakresie Stats otrzymuje podsumowanie maksymalnie 80 grup za 30 dni, bez tekstów dziennika. Odświeżanie dziennika następuje po zapisie i powrocie do okna. Przetestuj pełny przepływ głosowy na rzeczywistym telefonie.
