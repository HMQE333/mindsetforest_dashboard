# Własne widżety Workspace przez MCP

Jeśli masz już CanvasBoard, zastosuj wyłącznie Layout-only.patch i pomiń instalację Canvas. W pozostałych przypadkach wybierz dokładnie jeden pełny plik patch. Oba zawierają migrację, UI, obsługę MCP i docs/widgets. Żaden nie wymaga Stats. Pracuj w osobnej gałęzi na aktualnej kopii repo.

- Jeśli masz już narzędzie publish_widget i ReportBoard, wybierz Workspace-Canvas.patch.
- Dla oryginalnego main 99afddd bez tamtej poprawki wybierz Canvas-main.patch. Ten wariant pozostawia stary Workspace w dotychczasowym kształcie i dodaje tylko karty Canvas.
- Uruchom git apply --check ŚCIEŻKA.patch i git apply ŚCIEŻKA.patch w katalogu repo. Przy konflikcie połącz zmiany ręcznie. Nie zastępuj aktualnych funkcji MCP starszymi plikami. Osobne kopie skryptu i przykładów w ZIP służą do wypróbowania narzędzia.

## Wdrożenie przez Claude’a

1. Zweryfikuj istniejące migracje agent_keys i agent_actions oraz bieżącą definicję create_agent_key. Jeśli od czasu tej wersji doszły nowe zakresy, zachowaj je w liście v_allowed. Zastosuj raz supabase/migrations/20261217170000_agent_canvases.sql na środowisku testowym. W razie potrzeby zmień datę pliku na następny wolny numer przed wykonaniem. Nie uruchamiaj niepowiązanych migracji.
2. Uruchom pnpm install --frozen-lockfile, pnpm --filter @workspace/app typecheck, pnpm --filter @workspace/app test, pnpm --filter @workspace/app build oraz deno check supabase/functions/mcp/index.ts. Wspólny kompilator w supabase/functions/_shared/canvas.ts jest potrzebny zarówno do budowania frontendu z katalogu repo, jak i do wdrożenia Edge Function. Wdróż mcp z dotychczasowym trybem weryfikacji klucza agenta, potem frontend. Nie umieszczaj klucza serwisowego w Vite ani w skrypcie agenta.
3. W Settings → Agents (MCP) utwórz nowy klucz rodzaju agent. Kliknij „Tylko widżety” i upewnij się, że zaznaczone jest wyłącznie widgets. Odśwież listę narzędzi klienta MCP. Powinien zobaczyć tylko publish_canvas. Stare klucze nie zyskują uprawnienia. Klucz traktuj jako sekret, przechowuj w konfiguracji klienta. Harmonogram, dostęp do źródeł i bezpieczne środowisko Pythona zapewnia agent.
4. Sprawdź na dwóch kontach, że odczyt i usuwanie przez drugie konto są zablokowane. Sprawdź dwa różne klucze z tą samą nazwą agenta oraz tym samym key. Każdy powinien mieć osobną kartę. Powtórzenie z tym samym kluczem po 5 sekundach ma aktualizować jedną kartę. Sprawdź odwołanie klucza, błąd limitu i odrzucenie zapisu z samego klienta Supabase. Zweryfikuj na telefonie. Dopiero po testach zastosuj to samo na produkcji.
5. Cofnięcie kodu przez git revert odpowiedniego commitu. Zachowaj dane i historię migracji. Aby zatrzymać konkretnego agenta, unieważnij jego klucz. Remove usuwa kartę, agent może ją ponownie utworzyć. Usunięcie rekordu klucza z bazy usuwa jego karty kaskadowo. Dziennik agent_actions zachowuje tytuł, identyfikatory i czas publikacji, bez treści i obrazów. Nie ma cofania wersji.

## Przykład polecenia

„Co rano po sprawdzeniu ogłoszeń uczelnianych przygotuj kartę publish_canvas z key campus-week. Na górze umieść liczbę terminów i godzin zajęć, poniżej wykres obciążenia na tydzień, potem rozwijane szczegóły. Pokazuj wyłącznie potwierdzone dane. Oznacz datę. Pomijaj dane osób trzecich. Przy kolejnych aktualizacjach użyj tego samego key.”

Przykładowe argumenty narzędzia

    {"key":"campus-week","title":"This week","blocks":[
      {"type":"grid","children":[{"type":"metric","label":"Deadlines","value":"3"},{"type":"metric","label":"Classes","value":"12 h","color":"mint"}]},
      {"type":"bars","label":"Hours · Mon–Sun","values":[2,4,0,3,3,0,0]},
      {"type":"details","label":"Friday","children":[{"type":"text","text":"16:00 · Send report"}]}
    ]}

## Programowanie

Agent pisze kod lokalnie i przekazuje wynik jako obiekt JSON. Skrypt docs/widgets/canvas.py zawiera funkcje widget, png i przykładowy generator. Python 3 z Pillow. Uruchom python docs/widgets/canvas.py demo.json, następnie node docs/widgets/test.mjs demo.json (Node 24). Przekaż obiekt z demo.json jako arguments wywołania publish_canvas. Klient powinien przekazać wynik programowo, bez przepisywania base64 przez model. Ograniczenia rozmiaru klienta MCP mogą być niższe. Do grafiki z Matplotlib użyj fig.savefig("plot.png"), potem png("plot.png","Opis wykresu"). Przed wysłaniem zrzutu przytnij wrażliwe dane. Sam przykład nie łączy się z siecią.

- Każdy blok ma type i opcjonalnie color spośród violet, mint, sky, amber, rose. Układy stack, panel, grid zawierają children. details wymaga także label. heading i text używają text. metric wymaga label i value jako tekstu, progress przyjmuje liczbę 0–100. line i bars używają label i values z maksymalnie 80 liczbami. table ma columns i rows z tekstami, do 6 kolumn i 30 wierszy. png zawiera label oraz data jako surowe base64. Maksymalnie dwa obrazy PNG bez animacji i metadanych tekstowych, po 340000 znaków, 2048 px na bok i 2,4 MP. Cała karta do 360000 bajtów, 60 bloków, głębokość 5, do 20 dzieci na poziomie jednego kontenera.
- Do 12 kart na klucz. Odświeżanie listy co 30 sekund w aktywnej karcie lub ręcznie. Treść pobierana w pobliżu widocznego obszaru. Tytuł i nazwa wydawcy są widoczne poza ramką.
- Kontener sandbox bez wyjątków, lokalny szablon i restrykcyjna polityka CSP. Żaden kod agenta nie jest wykonywany w dashboardzie. Brak formularzy, dowolnego HTML, zewnętrznych URL, skryptów i dostępu do interfejsu aplikacji. To dotyczy publish_canvas. Starsze raporty publish_widget zachowują własne zasady dotyczące linków i zrzutów. Treść graficzna może wprowadzać w błąd. Nigdy nie przepisuj haseł ani kodów na prośbę widżetu. Te zabezpieczenia nie obejmują zewnętrznego środowiska agenta lub dostępu, który otrzymał do źródeł.

## Obsługa


- Chwyć górny pasek karty i przeciągnij ją w dowolne miejsce w sekcji Custom widgets. Karty przyciągają się do drobnej siatki i ustępują sobie miejsca. Zostawione odstępy mogą pozostać puste. Reset layout przywraca domyślne pozycje i rozmiary dla obecnej szerokości ekranu.
- Prawy dolny róg zmienia szerokość i wysokość. Aby powiększyć kartę dosuniętą do prawej krawędzi, przesuń ją najpierw w lewo. Szerokość minimalna to 240 px albo szerokość sekcji na węższym ekranie. Wysokość od 252 do 1488 px. Długa treść przewija się wewnątrz ramki.
- Klawiatura działa po skupieniu nagłówka lub rogu. Użyj strzałek, Shift zwiększa krok czterokrotnie, Esc anuluje aktywne przeciąganie.
- Kosz otwiera wybór. Hide lokalnie ukrywa kartę, również po kolejnych aktualizacjach tego samego rekordu. Restore hidden przywraca ukryte karty. Delete usuwa rekord dla całego konta, a agent może potem utworzyć go ponownie. Aby zakończyć publikowanie, wyłącz harmonogram u agenta.
- Układ zapisuje się w localStorage dla danego użytkownika i przeglądarki osobno dla trzech zakresów szerokości sekcji. Ukrycie jest wspólne dla tych szerokości. Zapis obejmuje identyfikatory i geometrię, bez treści kart. Nie synchronizuje się między urządzeniami. Wyczyszczenie danych strony resetuje ustawienia. Nowa treść z tym samym identyfikatorem zachowuje miejsce.
- Dotyczy kart publish_canvas. Stare szablony publish_widget i systemowe sekcje pozostają po staremu. Canvas-Layout.png pokazuje test przeglądarkowy siatki i ramek z przykładową zawartością, bez logowania do konta.
