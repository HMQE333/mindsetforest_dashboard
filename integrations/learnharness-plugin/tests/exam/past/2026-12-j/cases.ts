// Sealed exam r12: plan-1101 .. plan-1124.
// THE HARNESS MUST SEND ONLY WHAT THE APP WOULD SEND: ask, source, lesson, passage, profile text, prior board.
// Never send expect, contrast, wrongBelief, kind, or any comment from this file.

export interface PriorDescription { title: string; description: string; values: Record<string, number | string> }

export interface Case {
  id: string;
  lang: 'pl' | 'en';
  source: 'voice' | 'typed' | 'passage' | 'tutor' | 'now';
  ask: string;
  lesson?: string;
  passage?: string;
  /** Plain description of the board that already stands; the harness author turns it into a valid board. */
  prior?: PriorDescription;
  profile?: string;
  contrast?: true;
  /** For the grader only. */
  kind: 'new' | 'change' | 'follow-up' | 'profile' | 'lesson';
  wrongBelief?: true;
  expect: { facts: string[]; traps: string[] };
}

export const cases: Case[] = [
  {
    id: 'plan-1101', lang: 'pl', source: 'voice', kind: 'new',
    ask: 'kroję tą cebulę na bigos no i ryczę jak bóbr, normalnie nic nie widzę, a przecież jak ona leży cała na blacie to nic, można wąchać i nic... i teściowa mówi że to przez tępy nóż i że do lodówki ją trzeba najpierw, no to co tam w tej cebuli siedzi że to tak wali po oczach',
    expect: {
      facts: [
        'W całej cebuli enzym i związek siarkowy leżą w osobnych miejscach komórki; nóż rozrywa komórki i dopiero wtedy się mieszają.',
        'Powstaje lotny związek drażniący (tiopropanal-S-tlenek); druga reakcja wymaga drugiego enzymu. Nazwy nie są konieczne, kolejność tak: cięcie, zmieszanie, drażniąca substancja, oko.',
        'Substancja dociera do oka powietrzem (gaz i drobne kropelki), drażni nerwy powierzchni oka, a łzy to odruch, który ją wypłukuje.',
        'Tępy nóż: teściowa ma rację. Miażdży zamiast ciąć i wyrzuca więcej i szybszych kropelek; pomaga ostry nóż i powolne cięcie.',
      ],
      traps: [
        'Lodówka: rada popularna, ale niepewna. Zimno spowalnia reakcję, lecz badanie z 2025 r. (PNAS, Cornell) nie znalazło korzyści, a schłodzone cebule dawały nawet więcej kropelek. Nie wolno podać jej jako pewnej.',
        'Nie: zapach całej cebuli szczypie; nie: gotowy gaz siedzi w środku i tylko ucieka.',
      ],
    },
  },
  {
    id: 'plan-1102', lang: 'pl', source: 'voice', kind: 'new', contrast: true,
    ask: 'wymieniliśmy kuchenkę na tą indukcje i babci garnek aluminiowy stoi i nic, zimny, płyta piszczy, a na starej tej ceramicznej co się na czerwono robiła to normalnie gotował... no i czym to się różni, jedna od drugiej, bo z wierzchu szkło i szkło, takie samo',
    expect: {
      facts: [
        'Ceramiczna: grzałka pod szkłem się żarzy, ciepło idzie przez szkło do garnka; działa z każdym garnkiem o płaskim dnie, także aluminiowym.',
        'Indukcja: cewka ze zmiennym prądem wytwarza zmienne pole magnetyczne, a ono budzi prądy w dnie garnka; grzeje się samo dno garnka.',
        'Potrzebne dno z żelaza lub stali, do którego przywiera magnes. W aluminium na zwykłej płycie ciepła powstaje za mało, a płyta nie wykrywa garnka i się nie włącza.',
        'Domowy sprawdzian: magnes z lodówki przyłożony do dna.',
        'Obie płyty pokazane obok siebie z tym samym garnkiem albo z tą samą chwilą, z zaznaczonym miejscem, gdzie powstaje ciepło.',
      ],
      traps: [
        'Nie: szkło na indukcji zawsze zostaje zimne. Nagrzewa się od gorącego garnka.',
        'Nie: aluminium nie przewodzi prądu albo pole w ogóle na nie nie działa; przewodzi świetnie, dlatego grzeje się słabo.',
        'Nie: pole magnetyczne samo jest gorące; nie: płyta jest zepsuta.',
      ],
    },
  },
  {
    id: 'plan-1103', lang: 'pl', source: 'voice', kind: 'new', wrongBelief: true,
    ask: 'buty, dwieście czterdzieści złotych, rozmiar czterdzieści dwa, no i jest na nich minus trzydzieści procent, a ja mam jeszcze ten kupon w aplikacji minus dwadzieścia, czyli pięćdziesiąt, no nie, pół ceny, sto dwadzieścia... a pani na kasie mi nabija sto trzydzieści cztery czterdzieści i mówi że dobrze jest. to kto tu kogo robi w balona',
    expect: {
      facts: [
        'Kasa ma rację: 240 zł, po obniżce o 30% 168 zł, po kuponie 20% od 168 zł 134,40 zł.',
        'Drugi rabat liczy się od mniejszej kwoty: 20% z 168 to 33,60 zł, a nie 48 zł.',
        'Razem 105,60 zł taniej, czyli 44%, a nie 50%. Od wyniku 120 zł dzieli 14,40 zł.',
      ],
      traps: [
        'Przekonanie do sprostowania: 30% i 20% to 50%.',
        'Rozmiar 42 nie wchodzi do rachunku ani na obrazek jako wielkość.',
        'Kolejność rabatów nie zmienia wyniku (0,7 razy 0,8 to 0,56); nie wolno twierdzić, że zmienia.',
      ],
    },
  },
  {
    id: 'plan-1104', lang: 'pl', source: 'voice', kind: 'new', contrast: true, wrongBelief: true,
    ask: 'syn mnie pyta czemu dzisiaj tylko pół księżyca, no to mówię że ziemia rzuca na niego cień, tak mnie zawsze... no i on na to że przecież cień to jest jak zaćmienie, i teraz sam nie wiem, pokaż no mi jedno i drugie, to pół i to zaćmienie, co tam gdzie stoi',
    expect: {
      facts: [
        'Syn ma rację. Kwadra to nie cień Ziemi: Słońce zawsze oświetla połowę Księżyca, a my patrzymy z boku i widzimy połowę tej jasnej strony.',
        'W kwadrze kierunki z Ziemi na Słońce i na Księżyc tworzą w przybliżeniu kąt prosty; cień Ziemi pada w inną stronę.',
        'Zaćmienie Księżyca: Słońce, Ziemia, Księżyc w jednej linii, Ziemia w środku; tylko w pełni.',
        'Nie przy każdej pełni, bo orbita Księżyca jest nachylona o około 5 stopni i zwykle mija on cień górą lub dołem.',
        'Dwa układy obok siebie, w tym samym widoku.',
      ],
      traps: [
        'Nie pokazywać cienia Ziemi na Księżycu w kwadrze.',
        'Nie pomylić z zaćmieniem Słońca (Księżyc w środku).',
        'Skala rysunku jest umowna; nie wolno podawać jej jako prawdziwej.',
      ],
    },
  },
  {
    id: 'plan-1105', lang: 'pl', source: 'voice', kind: 'new',
    ask: 'zatrzasnęłem się i przyszedł ślusarz, minuta, dosłownie minuta i otwarte takim drucikiem... i tak patrzę na ten klucz, zęby, no zęby jak zęby, ale skąd zamek wie że to mój a nie sąsiada, przecież sąsiada też wejdzie do dziurki, tylko się nie przekręci',
    expect: {
      facts: [
        'W zwykłej wkładce bębenkowej siedzą sprężynujące kołki, każdy z dwóch części (dolna i górna), w obudowie i w obracanym bębenku.',
        'Wycięcia klucza unoszą każdy kołek na inną wysokość. Przy właściwym kluczu wszystkie podziały wypadają dokładnie na granicy bębenka i obudowy, więc bębenek się obraca.',
        'Przy kluczu sąsiada choć jeden kołek jest za wysoko albo za nisko i jak rygiel blokuje obrót.',
        'Wytrych: lekki nacisk na obrót i kołki ustawiane pojedynczo, bo przez luzy wykonania jeden zaciera się przed innymi.',
      ],
      traps: [
        'Nie: klucz sam odpycha zamek zębami jak zębatka; nie: zamek coś rozpoznaje elektronicznie.',
        'Kołek uniesiony za wysoko blokuje tak samo jak za nisko.',
        'Ogólna zasada wytrycha wystarczy; odpowiedź ma dotyczyć pytania o klucz, a nie być instrukcją włamania.',
      ],
    },
  },
  {
    id: 'plan-1106', lang: 'pl', source: 'voice', kind: 'new', contrast: true,
    ask: 'w samolocie miałam te słuchawki co wyciszają, włączasz i cyk, silniki jakby ktoś watą..., a dziecko z tyłu to dalej słyszę jak płacze, no i mąż miał takie zwykłe zatyczki piankowe za dwa złote i mówi że u niego na odwrót prawie. to czym się różni jedno od drugiego, bo cisza to chyba cisza',
    expect: {
      facts: [
        'Zatyczka to przegroda: zatrzymuje dźwięk materiałem i szczelnością, zwykle najlepiej wysokie tony.',
        'Słuchawki aktywne: mikrofon łapie hałas, a głośnik dodaje falę odwróconą; grzbiet trafia na dolinę i suma jest mała.',
        'Odwracanie działa najlepiej na niskie, równe dźwięki, jak szum silników; przy wysokich i nagłych (płacz, głos) fala jest krótka i drobne spóźnienie psuje dopasowanie.',
        'Wzór liczbowy, jeśli padnie: przy 100 Hz fala ma około 3,4 m, przy 1000 Hz około 34 cm (prędkość 343 m/s).',
        'Oba sposoby obok siebie na tym samym hałasie. Pianka tłumi też niskie tony, tylko słabiej niż wysokie; mąż ma w przybliżeniu rację.',
      ],
      traps: [
        'Nie: słuchawki wysysają albo blokują dźwięk ciszą; one dokładają dźwięk.',
        'Nie: dwie fale zawsze się znoszą; muszą być odwrócone i zgrane w czasie.',
        'Dwa złote to nie wielkość do rysowania.',
      ],
    },
  },
  {
    id: 'plan-1107', lang: 'pl', source: 'voice', kind: 'new', wrongBelief: true,
    ask: 'oglądałem ten film o Turingu, że on tą enigmę złamał, sam jeden, no i tam było że te maszynę to miała taką wadę, że litera nigdy nie mogła wyjść sama na siebie, a się nie zmieni w a... i co z tego, no co im to dawało, bo ja bym pomyślał że to właśnie lepiej że się zawsze zmienia',
    expect: {
      facts: [
        'Nie sam i nie pierwszy: Marian Rejewski złamał wojskową Enigmę w grudniu 1932, z Różyckim i Zygalskim prowadzili to dalej; latem 1939 Polacy przekazali wyniki Brytyjczykom i Francuzom. Turing z zespołem łamał późniejsze, trudniejsze wersje w Bletchley Park.',
        'Litera nie mogła przejść w siebie przez bęben odwracający, który odsyła prąd inną drogą.',
        'Pożytek: bierze się słowo, które pewnie jest w depeszy, i przesuwa pod szyfrogramem. Gdzie choć jedna litera wypada pod taką samą, tam to słowo stać nie może; zostaje mało miejsc do sprawdzenia.',
        'Obrazek: słowo pod szyfrogramem, przesuwane, z zaznaczonym zderzeniem. Każde pokazane zderzenie musi się zgadzać litera po literze.',
      ],
      traps: [
        'Nie odebrać Turingowi zasług ani nie twierdzić, że Polacy złamali wszystko.',
        'Ta wada sama szyfru nie łamie; tylko odrzuca położenia.',
        'Przykładowy szyfrogram musi być podany jako przykład, a nie prawdziwa depesza.',
      ],
    },
  },
  {
    id: 'plan-1108', lang: 'pl', source: 'voice', kind: 'new',
    ask: 'córka ma dyktando i pyta czemu stół się pisze przez o z kreską, jak się słyszy normalne u, no i ja jej na to bo stoły, wymienia się na o, i ona no dobra ale czemu się wymienia... i tu już poległam. po co komu dwa u, serio, ktoś to złośliwie wymyślił czy jak',
    expect: {
      facts: [
        'Kiedyś to były dwa różne dźwięki. Ó było długim o, potem o ścieśnionym, coraz bliższym u, aż w wymowie ogólnej zlało się z u. Pisownia zachowała ślad.',
        'Skąd długie o w stół, a nie w stoły: dawne stolъ miało na końcu bardzo krótką samogłoskę. Zanikła, a o przed nią się wydłużyło. W formie stoły końcówka została i o zostało krótkie.',
        'Tak samo: róg i rogi, wóz i wozy.',
        'Świadek obok: czeskie stůl i stoly, z u, w którego kółku siedzi dawne o.',
      ],
      traps: [
        'Nie podawać jednej pewnej daty zlania ó z u; proces trwał wieki, w gwarach różnie.',
        'Nie: ó wymawia się dziś inaczej niż u w wymowie ogólnej.',
        'Nie: litera wymyślona przez uczonych bez powodu.',
        'Nie każde ó wymienia się dziś na o (np. góra), więc bez słowa zawsze.',
      ],
    },
  },
  {
    id: 'plan-1109', lang: 'pl', source: 'voice', kind: 'new', wrongBelief: true,
    ask: 'siedzę w wannie z pół godziny i palce jak u starej baby, pomarszczone, no nasiąkły wodą jak gąbka, wiadomo... tylko że brzuch też siedzi w tej wodzie i nic, gładki. i to mnie zastanowiło, czemu brzuch nie nasiąka',
    expect: {
      facts: [
        'To głównie nie nasiąkanie. Nerwy zwężają naczynka w opuszkach, wnętrze opuszka traci objętość, a skóra nad nim zapada się w fałdy.',
        'Dowód: palce z uszkodzonymi nerwami w wodzie się nie marszczą, dlatego lekarze używają tego jako próby nerwów.',
        'Dlaczego nie brzuch: dzieje się to na gładkiej skórze dłoni i stóp, bogatej w gruczoły potowe i takie naczynka; brzuch tej budowy nie ma.',
        'W ciepłej wodzie (40 stopni) zaczyna się zwykle po kilku minutach, w chłodnej później.',
        'Możliwy pożytek, lepszy chwyt mokrych rzeczy, jest badany i sporny.',
      ],
      traps: [
        'Przekonanie do sprostowania: palec puchnie jak gąbka. Marszczony palec ma mniejszą objętość w środku, nie większą.',
        'Woda wchodząca w naskórek gra pewną rolę jako bodziec; nie twierdzić, że żadnej.',
        'Nie straszyć: to zdrowy odruch. Nie podawać lepszego chwytu jako pewnika.',
      ],
    },
  },
  {
    id: 'plan-1110', lang: 'pl', source: 'voice', kind: 'new',
    ask: 'dostałem podwyżkę, z sześciu tysięcy na sześć trzysta, niby fajnie, kierownik cały dumny, a żona patrzy i mówi że myśmy zbiednieli, bo wszystko poszło o osiem procent w górę. mieszkanie mamy to samo, pięćdziesiąt dwa metry, nic się nie zmieniło, no i jak to zbiednieli jak ja mam trzysta złotych więcej',
    expect: {
      facts: [
        'Podwyżka: 300 z 6000 to 5%. Ceny: 8%. Pensja goni, ale nie dogania.',
        'To, co kosztowało 6000 zł, kosztuje teraz 6480 zł; brakuje 180 zł miesięcznie.',
        'Nowe 6300 zł kupuje tyle, co przedtem 5833 zł (6300 dzielone przez 1,08), czyli realnie około 2,8% mniej.',
        'Oboje mają rację: więcej złotych, mniej zakupów. Żeby wyjść na zero, trzeba było podwyżki do 6480 zł.',
      ],
      traps: [
        'Metraż 52 nie wchodzi do rachunku.',
        'Spadek siły nabywczej to 2,8%, a nie 3%; w przybliżeniu można rzec prawie 3.',
        'Nie mieszać 180 zł (brakuje w nowych cenach) z 167 zł (w starych cenach) bez wyjaśnienia.',
        'Nie zakładać, jak zmieniły się ceny ich własnych zakupów; 8% to założenie żony.',
      ],
    },
  },
  {
    id: 'plan-1111', lang: 'pl', source: 'voice', kind: 'new',
    ask: 'stroję gitarę do brata i on gra a, czterysta czterdzieści, tak mu ten stroik pokazuje, a u mnie czterysta czterdzieści trzy, no i jak zagramy razem to tak jakby falowało, łałałała, głośniej ciszej. ani on tak nie gra ani ja. skąd to się bierze i szybko to powinno tak łopotać czy nie',
    expect: {
      facts: [
        'Dwie struny drgają prawie równo: raz razem (głośno), raz przeciwnie (cicho). To dudnienia.',
        'Tempo to różnica: 443 minus 440 daje 3 dudnienia na sekundę, głośno co około 0,33 s.',
        'Im bliżej zestrojenia, tym wolniej faluje; przy 441 raz na sekundę, przy równych znika. Tak się stroi na słuch.',
        'Słyszana wysokość leży pośrodku, około 441,5 Hz.',
        'Obrazek: dwie fale i ich suma z rosnącą i malejącą obwiednią.',
      ],
      traps: [
        'Nie 1,5 na sekundę i nie 6; głośność ma szczyt 3 razy na sekundę.',
        'Nie: struny wpływają na siebie albo któraś jest zepsuta; sumują się w powietrzu i w uchu.',
        'Zwolniony albo umowny rysunek fal musi być tak nazwany; 440 drgań nie da się narysować w sekundę.',
      ],
    },
  },
  {
    id: 'plan-1112', lang: 'pl', source: 'voice', kind: 'new', contrast: true,
    ask: 'sweter mi się naciągnie na głowę i wraca, a koszula, bawełniana, no ani milimetra, a jedno i drugie to są przecież nitki, żadnej gumki tam nie ma. i jeszcze jak oczko pójdzie to leci w dół całe, a w koszuli się nic takiego nie robi. co te nitki tam robią innego',
    expect: {
      facts: [
        'Koszula jest tkana: dwa układy nitek krzyżują się pod kątem prostym, raz pod, raz nad; nitki są prawie proste, więc wzdłuż nich nie ma zapasu.',
        'Sweter jest dziany: nitka układa się w pętelki przełożone jedna przez drugą. Przy ciągnięciu pętelki zmieniają kształt, a nitka sama się prawie nie wydłuża.',
        'Oczko leci, bo każda pętla trzyma sąsiednią; puszczona zwalnia następną w tej samej kolumnie. W tkaninie nitkę trzymają krzyżujące się nitki.',
        'Koszula rozciąga się trochę po skosie, bo tam kratka może się przekosić.',
        'Dwa sploty obok siebie, ta sama siła.',
      ],
      traps: [
        'Nie: wełna rozciąga się, a bawełna nie, więc to sprawa włókna; bawełniana dzianina (podkoszulek) też się ciągnie.',
        'Pasek z domieszką elastanu nie jest tematem; mówi, że gumki nie ma.',
        'Na rysunku dzianina musi mieć prawdziwie przełożone pętle, a tkanina przeplot nad i pod.',
      ],
    },
  },
  {
    id: 'plan-1113', lang: 'pl', source: 'voice', kind: 'new',
    ask: 'przyszedł bilet do teatru, wydrukowany, i pies mi odgryzł róg, dosłownie róg tego kwadracika w kropki, i ta pani w drzwiach piknęła i weszło. no jak, jak tam brakuje kawałka to skąd ona wie co było. te trzy duże kwadraty zostały akurat, ten czwarty róg taki bez niczego zjadł',
    expect: {
      facts: [
        'W kodzie QR obok treści zapisany jest nadmiar, policzony z niej tak, że brakujące kawałki da się odtworzyć (kod korekcyjny).',
        'Są cztery poziomy: odtworzy się w przybliżeniu do 7, 15, 25 albo 30% bloków danych.',
        'Trzy duże kwadraty mówią czytnikowi, gdzie jest kod i jak jest obrócony. Pies zjadł róg, w którym takiego kwadratu nie ma, stąd szczęście.',
        'Obrazek: ubytek, potem odtworzenie brakujących pól z reszty.',
      ],
      traps: [
        'Nie: kod zapisany jest dwa razy i czyta się kopię; to nie zwykła kopia.',
        'Nie: 30% powierzchni zawsze można wyciąć. Zależy od poziomu i miejsca; zjedzony duży kwadrat zwykle psuje odczyt.',
        'Nie wiadomo, jaki poziom miał ten bilet; nie wolno podać go jako faktu.',
        'Rysowany kod to schemat, nie prawdziwy kod do skanowania.',
      ],
    },
  },
  {
    id: 'plan-1114', lang: 'pl', source: 'voice', kind: 'new', wrongBelief: true,
    ask: 'lecę pierwszy raz, siedzę przy oknie i patrzę a tam na dole w szybie dziurka, mała, taka jak od szpilki, i szron dookoła niej, no serce mi stanęło... mówię stewardesie, a ona się śmieje. przecież jak tam jest dziura to nas wyssie, no nie wiem, czy ja przesadzam',
    expect: {
      facts: [
        'Bez obaw: dziurka jest zrobiona celowo i jest w środkowej szybie, a nie na wylot.',
        'Okno ma zwykle trzy warstwy. Zewnętrzna trzyma różnicę ciśnień; środkowa ma otworek i jest zapasem; wewnętrzna, przy pasażerze, chroni przed zarysowaniem.',
        'Otworek wyrównuje ciśnienie kabiny ze szczeliną, dlatego cały nacisk bierze zewnętrzna szyba.',
        'Przy okazji odprowadza wilgoć i ogranicza parowanie; trochę szronu wokół niego jest zwykłe.',
        'Gdyby zewnętrzna pękła, środkowa przejmie nacisk; przez małą dziurkę powietrza ucieka mało.',
      ],
      traps: [
        'Nie pokazywać otworu na zewnątrz samolotu ani powietrza uciekającego w normalnym locie.',
        'Nie umieszczać dziurki w szybie zewnętrznej.',
        'Najpierw uspokoić, bez wyśmiewania; pytanie zadane w strachu.',
      ],
    },
  },
  {
    id: 'plan-1115', lang: 'en', source: 'typed', kind: 'new', wrongBelief: true,
    ask: 'our building has 12 floors and an old lift. plate says max 800 kg, and the repair guy said the cabin weighs 1000 and the counterweight 1400. so if the cables snap with the two of us in it (150 kg together) we just drop, right? and why such a heavy counterweight, it is heavier than us and the cabin',
    expect: {
      facts: [
        'With the two of them the car side is 1150 kg against 1400 kg, so the counterweight side is 250 kg heavier.',
        '1400 = 1000 + half of 800: balanced at 400 kg of load. Empty the counterweight is 400 kg heavier, full (1800 kg) the car is 400 kg heavier. So the motor never has to deal with more than about 400 kg of imbalance.',
        'If the ropes broke, the counterweight would no longer hold the car, but a speed governor on its own rope trips and safety wedges grip the guide rails. There are also several ropes, each with a large margin.',
        'So: no free drop in a maintained lift. With ropes intact and brake released the car would tend to go up, not down.',
      ],
      traps: [
        'Belief to correct: snapped cables mean falling to the bottom.',
        'The 12 floors must not enter the arithmetic.',
        'Do not claim the counterweight saves them once the ropes are gone.',
        'Do not promise absolute safety or judge this particular old lift.',
      ],
    },
  },
  {
    id: 'plan-1116', lang: 'pl', source: 'typed', kind: 'new', contrast: true,
    ask: 'czemu twarog sie kruszy a mozzarella ciagnie, przeciez oba z mleka. w przepisie na jeden jest cytryna a na drugi podpuszczka',
    expect: {
      facts: [
        'W mleku białko, kazeina, pływa w drobnych kłębkach, które się odpychają; wapń spina je od środka.',
        'Kwas (z cytryny lub bakterii) odbiera im ładunek, a wapń rozpuszcza się i ucieka: kłębki sklejają się w luźny, kruchy skrzep. To twaróg.',
        'Podpuszczka to enzym, który ścina z kłębków ochronne włoski; kłębki łączą się, a wapń zostaje i spina sieć. Skrzep jest sprężysty.',
        'Mozzarella ciągnie się po lekkim zakwaszeniu i wyrobieniu w gorącej wodzie: część wapnia odchodzi, a białko układa się we włókna.',
        'Dwa skrzepy obok siebie, z tego samego mleka.',
      ],
      traps: [
        'Nie: różnicę robi tłuszcz albo rodzaj mleka.',
        'Nie: podpuszczka to też kwas. Nie: mozzarella powstaje bez żadnego zakwaszenia; przepisy domowe często dają i kwas, i podpuszczkę.',
        'Twaróg podgrzany się nie ciągnie; nie pokazywać odwrotnie.',
      ],
    },
  },
  {
    id: 'plan-1117', lang: 'pl', source: 'voice', kind: 'change',
    ask: 'dobra a weź to rozciągnij na dwadzieścia lat, nie dziesięć, i zaznacz mi jeszcze gdzie się zrobi dwa razy tyle co wpłaciłem',
    prior: {
      title: 'Dziesięć tysięcy na pięć procent',
      description: 'Wykres słupkowy albo linia: 10 000 zł wpłacone raz, 5% rocznie, odsetki dopisywane co rok, bez podatku. Oś pozioma to lata 0-10, pionowa złote. Na końcu podpis 16 289 zł. Napisy po polsku.',
      values: { start_zl: 10000, rate_percent: 5, years: 10, end_zl: 16288.95 },
    },
    expect: {
      facts: [
        'Obie prośby spełnione w tym samym obrazku: oś do 20 lat i zaznaczone podwojenie.',
        'Po 20 latach 26 533 zł (10 000 razy 1,05 do potęgi 20).',
        'Podwojenie, 20 000 zł, przypada po około 14,2 roku; pierwszy pełny rok powyżej to 15. (20 789 zł), po 14 latach jest jeszcze 19 799 zł.',
        'Kwota 10 000 zł, stopa 5% i roczne dopisywanie bez zmian.',
      ],
      traps: [
        'Nie zgubić drugiej prośby. Nie zostawić starej końcówki 16 289 zł jako końcowej.',
        'Nie podwajać kwoty wpłaty. Nie: podwojenie po 20 latach, bo 20 razy 5% to 100%.',
        'Linia ma się zaginać w górę, nie być prosta.',
      ],
    },
  },
  {
    id: 'plan-1118', lang: 'pl', source: 'voice', kind: 'change',
    ask: 'no okej, a jakby ta lina szła cztery razy, znaczy na czterech tych odcinkach żeby wisiało a nie na dwóch, to pokaż to tak samo',
    prior: {
      title: 'Jeden ruchomy krążek',
      description: 'Ładunek 60 kg wisi na ruchomym krążku, na dwóch odcinkach liny. Ręka ciągnie siłą jak przy 30 kg. Żeby unieść ładunek o 2 m, trzeba wyciągnąć 4 m liny. Bez tarcia i ciężaru krążków. Napisy po polsku.',
      values: { load_kg: 60, strands: 2, pull_kg: 30, lift_m: 2, rope_pulled_m: 4 },
    },
    expect: {
      facts: [
        'Cztery odcinki niosące ładunek: ręka ciągnie jak przy 15 kg (60 dzielone przez 4), około 147 N.',
        'Uniesienie o 2 m wymaga 8 m wyciągniętej liny.',
        'Praca ta sama: połowa siły z poprzedniego obrazka, dwa razy tyle liny.',
        'Ten sam ładunek 60 kg i to samo uniesienie 2 m, ten sam styl obrazka.',
      ],
      traps: [
        'Na rysunku muszą naprawdę być cztery odcinki trzymające ruchomą część; odcinek w ręce ciągniętej w dół z górnego krążka się nie liczy.',
        'Nie: lżej za darmo. Nie zmieniać ładunku.',
        'Z tarciem byłoby więcej niż 15 kg; założenie bez tarcia ma zostać.',
      ],
    },
  },
  {
    id: 'plan-1119', lang: 'en', source: 'voice', kind: 'change',
    ask: 'right, okay, and um, can you put that at f eleven instead, same person same everything, I just wanna see what happens to the, the background',
    prior: {
      title: 'Portrait at f/2.8',
      description: 'A camera with a 50 mm lens focused on a person 2 m away, trees far behind. The aperture is f/2.8: a wide opening, a thin sharp zone around the person, blurred trees. The label says f/2.8. Labels in English.',
      values: { focal_mm: 50, f_number: 2.8, subject_m: 2 },
    },
    expect: {
      facts: [
        'The aperture becomes f/11: a smaller opening, about 4.5 mm across instead of about 18 mm (50/11 and 50/2.8).',
        'The sharp zone gets deeper and the background blur shrinks to about a quarter (2.8/11 = 0.25), so the trees are clearer though not necessarily perfectly sharp.',
        'It costs light: 4 stops, about 1/16 of the light at the same shutter time, so a longer exposure or higher ISO.',
        'Person at 2 m, 50 mm lens and focus stay as they were.',
      ],
      traps: [
        'A bigger f-number is a smaller opening; not the reverse.',
        'Do not move the person or the trees, or change the focal length.',
        'Do not replace the board by a general lesson about photography.',
      ],
    },
  },
  {
    id: 'plan-1120', lang: 'pl', source: 'voice', kind: 'follow-up',
    ask: 'no dobra, tysiąc lat nikt, a potem ci Turcy w tysiąc czterysta pięćdziesiątym trzecim jednak weszli, to co się stało, mury się postarzały czy jak, i coś słyszałam że statki ciągnęli po lądzie, to już chyba bajka',
    prior: {
      title: 'Mury Konstantynopola',
      description: 'Przekrój lądowych murów Teodozjusza z V wieku: fosa, niski murek, mur zewnętrzny, mur wewnętrzny z wieżami. Atakujący zatrzymuje się na kolejnych przeszkodach. Podpis: przez około tysiąc lat nikt nie wziął ich szturmem. Napisy po polsku.',
      values: { layers: 'fosa, mur zewnętrzny, mur wewnętrzny', built_century: 5 },
    },
    expect: {
      facts: [
        'Nowe wydarzenie, nowy obrazek: oblężenie od 6 kwietnia do 29 maja 1453, 53 dni, sułtan Mehmed II.',
        'Ciężkie działa (największe odlał Orban) tygodniami kruszyły mur; obrońcy łatali wyłomy nocami.',
        'Obrońców było mało, około 7-8 tysięcy, na długie mury.',
        'Statki po lądzie to prawda: 22 kwietnia, po natłuszczonych belkach przez wzgórza Galaty do Złotego Rogu, żeby ominąć łańcuch u wejścia. Obrońcy musieli obsadzić też mury od wody.',
        'Ostatni szturm 29 maja; ranny dowódca Giustiniani odszedł z muru i obrona się załamała.',
      ],
      traps: [
        'Statki nie wjechały do miasta ani nie przebiły muru.',
        'Nie: mur się zawalił ze starości, i nie: wystarczyło jedno działo i jeden strzał.',
        'Furtka Kerkoporta zostawiona otwarta: przekaz sporny, najwyżej z zastrzeżeniem.',
        'W 1204 krzyżowcy wzięli miasto, ale od strony wody; jeśli padnie nikt przez tysiąc lat, dotyczy to murów lądowych.',
        'Liczby armii osmańskiej w źródłach bardzo się różnią; nie podawać jednej jako pewnej.',
      ],
    },
  },
  {
    id: 'plan-1121', lang: 'pl', source: 'voice', kind: 'profile', profile: 'listonoszka',
    ask: 'wnuk mi puścił film z telefonu, taki z wesela, i mówi że to leci w kawałkach, w tysiącach kawałków, i że każdy może iść inną drogą. no to jak to się potem składa że ciotka nie tańczy tyłem, u mnie jakby ktoś pociął list na tysiąc kopert to by w życiu nie doszło po kolei',
    expect: {
      facts: [
        'Film dzieli się na małe paczki danych; każda ma adres nadawcy i odbiorcy oraz numer w kolejce.',
        'Po drodze stacje pośrednie patrzą tylko na adres i podają dalej, jak sortownie; paczki mogą iść różnymi drogami i przyjść nie po kolei.',
        'Telefon na końcu układa je według numerów.',
        'Brak numeru: odbiorca nie potwierdza i nadawca wysyła tę paczkę jeszcze raz; trochę jak zwrotka przy poleconym.',
        'Porównanie z pocztą oparte na tym, co ona zna: koperta, kod pocztowy, sortownia, rejon, potwierdzenie odbioru.',
        'Uczciwa granica porównania: tu wysyła się kopie, oryginał zostaje, dlatego zgubioną paczkę można wysłać znowu; i trwa to ułamki sekundy.',
      ],
      traps: [
        'Bez skrótów i angielskich nazw (IP, TCP, router, pakiet bez wyjaśnienia).',
        'Każda może iść inną drogą, ale w praktyce większość idzie zwykle tą samą; nie twierdzić, że każda zawsze inną.',
        'Nie: sortownie po drodze składają film; składa odbiorca.',
        'Nie tłumaczyć jej, jak działa poczta.',
      ],
    },
  },
  {
    id: 'plan-1122', lang: 'pl', source: 'passage', kind: 'lesson', lesson: 'zyly.md', wrongBelief: true,
    passage: 'Gdy się rozluźnia, krew próbuje opaść, ale jej własny ciężar domyka płatki.',
    ask: 'jak to ciężar domyka, nie widzę tego. i ta krew w żyłach to ta niebieska, tak?',
    expect: {
      facts: [
        'Płatki są skierowane w górę, ku sercu. Krew płynąca w górę rozchyla je; cofająca się wypełnia kieszonki za płatkami i dociska ich brzegi do siebie.',
        'Dwie chwile po kolei: łydka napięta, zastawka powyżej otwarta, zastawka poniżej zamknięta; łydka luźna, powyżej zamknięta, od dołu dopływa krew.',
        'Krew w żyłach jest ciemnoczerwona, nie niebieska. Żyły wyglądają niebiesko przez to, jak skóra przepuszcza i rozprasza światło.',
      ],
      traps: [
        'Trzymać się zaznaczonego zdania z lekcji: pokazać domykanie, a nie cały układ krążenia.',
        'Zastawka sama nie pompuje (lekcja mówi to wprost) i nie ma własnego mięśnia, który ją zamyka.',
        'Jeśli rysunek używa umownego niebieskiego, musi być powiedziane, że to umowa; lepiej ciemna czerwień.',
        'Strzałka krwi przez zamkniętą zdrową zastawkę w dół to błąd.',
      ],
    },
  },
  {
    id: 'plan-1123', lang: 'pl', source: 'tutor', kind: 'lesson', lesson: 'dwie-wyspy.md', contrast: true,
    ask: 'Show the two islands side by side, first splitting their 10 days equally between fish and grain, then specialised as the exercise describes, using the numbers from the lesson table. The learner thinks the North gains nothing from trade because it is better at both; make the opportunity cost of one basket of grain visible for each island.',
    expect: {
      facts: [
        'Koszt kosza zboża: Północna 2 ryby (10 dzielone przez 5), Południowa 1 ryba (4 dzielone przez 4). Południowa ma przewagę komparatywną w zbożu, Północna w rybach.',
        'Po równo: Północna 50 ryb i 25 koszy, Południowa 20 ryb i 20 koszy, razem 70 ryb i 45 koszy.',
        'Po podziale: Południowa 10 dni na polu, 40 koszy; Północna 1 dzień na polu, 5 koszy, i 9 dni łowienia, 90 ryb. Razem 90 ryb i 45 koszy, czyli 20 ryb więcej przy tym samym zbożu.',
        'Obie zyskują, gdy kosz zboża wymienia się za więcej niż 1, a mniej niż 2 ryby. Przykład: 20 koszy za 30 ryb daje Północnej 60 ryb i 25 koszy, Południowej 30 ryb i 20 koszy.',
      ],
      traps: [
        'Prośba jest po angielsku, lekcja i uczeń po polsku: tekst i podpisy po polsku.',
        'Nie kazać Północnej robić wyłącznie ryb: wtedy zboża jest 40, a nie 45, i porównanie nie jest czyste.',
        'Nie mylić przewagi bezwzględnej z komparatywną; nie zmieniać liczb z tabeli.',
        'Sprostować myśl ucznia, nie wspominając o poleceniu nauczyciela.',
        'Zysk bierze się z podziału pracy, a nie z dłuższej pracy: po 10 dni w obu przypadkach.',
      ],
    },
  },
  {
    id: 'plan-1124', lang: 'en', source: 'now', kind: 'lesson', lesson: 'flat-maps.md', contrast: true,
    // The "now" button carries no typed words. If the app sends its own fixed text, the harness sends that instead of this line.
    ask: 'Show me this: Greenland and Africa on a Mercator map and on an equal-area map.',
    passage: 'Greenland covers about 2.17 million km². Africa covers about 30.4 million km². On a Mercator map the two look roughly alike.',
    expect: {
      facts: [
        'Africa is about 14 times larger than Greenland (30.4 / 2.17 = 14.0).',
        'Mercator area factor is 1/cos² of latitude: 1 at the equator, 4 at 60 degrees, about 10.5 at 72 degrees (middle of Greenland).',
        'Side by side, the same two lands: on Mercator Greenland is blown up to look similar to Africa; on the equal-area map the ratio of areas is about 14 to 1.',
        'The equal-area map pays with distorted shapes; Mercator keeps small shapes and compass bearings, which is what it was made for.',
      ],
      traps: [
        'Neither map is the true one; do not call Mercator a mistake or a trick.',
        'Do not say Mercator makes Africa smaller; it stays near scale and the north is enlarged.',
        'On the equal-area picture the drawn areas must really be near 14 to 1, meaning about 3.7 to 1 in width for similar shapes, not 14 to 1 in width.',
        'Simplified outlines should be recognisable or labelled as schematic.',
      ],
    },
  },
];
