"""Units as people say them after a number: 1 łyżeczka, 3 łyżeczki, 6 łyżeczek, 1,5 łyżeczki. Only common ones; any other
unit stays as it was written."""

import re

# One, two to four, five and more, a part of one. After a number people are counted "3 pacjentów", never "3 pacjenci".
_COUNTED = """
łyżeczka łyżeczki łyżeczek łyżeczki|łyżka łyżki łyżek łyżki|szklanka szklanki szklanek szklanki|filiżanka filiżanki filiżanek filiżanki|kubek kubki kubków kubka
butelka butelki butelek butelki|puszka puszki puszek puszki|kostka kostki kostek kostki|kromka kromki kromek kromki|porcja porcje porcji porcji|tabletka tabletki tabletek tabletki
kropla krople kropli kropli|sztuka sztuki sztuk sztuki|osoba osoby osób osoby|człowiek osoby ludzi człowieka|pacjent pacjentów pacjentów pacjenta|klient klientów klientów klienta
uczeń uczniów uczniów ucznia|chory chorych chorych chorego|kobieta kobiety kobiet kobiety|mężczyzna mężczyzn mężczyzn mężczyzny|dziecko dzieci dzieci dziecka|rodzina rodziny rodzin rodziny
auto auta aut auta|samochód samochody samochodów samochodu|miejsce miejsca miejsc miejsca|dom domy domów domu|mieszkanie mieszkania mieszkań mieszkania|drzewo drzewa drzew drzewa
krok kroki kroków kroku|słowo słowa słów słowa|strona strony stron strony|książka książki książek książki|zdjęcie zdjęcia zdjęć zdjęcia|film filmy filmów filmu|plik pliki plików pliku
pytanie pytania pytań pytania|zadanie zadania zadań zadania|błąd błędy błędów błędu|bilet bilety biletów biletu|zamówienie zamówienia zamówień zamówienia|paczka paczki paczek paczki
bakteria bakterie bakterii bakterii|komórka komórki komórek komórki|cząsteczka cząsteczki cząsteczek cząsteczki|atom atomy atomów atomu|zwierzę zwierzęta zwierząt zwierzęcia|raz razy razy razu
"""
_MEASURED = """
sekunda sekundy sekund sekundy|minuta minuty minut minuty|godzina godziny godzin godziny|doba doby dób doby|dzień dni dni dnia|noc noce nocy nocy|tydzień tygodnie tygodni tygodnia
miesiąc miesiące miesięcy miesiąca|kwartał kwartały kwartałów kwartału|rok lata lat roku|wiek wieki wieków wieku|metr metry metrów metra|kilometr kilometry kilometrów kilometra
centymetr centymetry centymetrów centymetra|milimetr milimetry milimetrów milimetra|litr litry litrów litra|gram gramy gramów grama|dekagram dekagramy dekagramów dekagrama
kilogram kilogramy kilogramów kilograma|tona tony ton tony|kaloria kalorie kalorii kalorii|kilokaloria kilokalorie kilokalorii kilokalorii|stopień stopnie stopni stopnia|punkt punkty punktów punktu
złoty złote złotych złotego|grosz grosze groszy grosza|dolar dolary dolarów dolara|procent procent procent procent|kilowatogodzina kilowatogodziny kilowatogodzin kilowatogodziny|wat waty watów wata
"""


def _table(text):
    forms = [tuple(entry.split()) for entry in re.split(r"[|\n]", text.strip())]
    return {word: entry for entry in forms for word in entry}


_THINGS = {**_table(_COUNTED), "ludzie": ("człowiek", "osoby", "ludzi", "człowieka"), "pacjenci": ("pacjent", "pacjentów", "pacjentów", "pacjenta"),
           "klienci": ("klient", "klientów", "klientów", "klienta"), "uczniowie": ("uczeń", "uczniów", "uczniów", "ucznia"), "chorzy": ("chory", "chorych", "chorych", "chorego")}
_PL = {**_table(_MEASURED), **_THINGS}
_EN = {**{w + "s": w for w in ("teaspoon", "spoon", "tablespoon", "cup", "bottle", "can", "portion", "slice", "piece", "car", "house", "tree", "step", "word", "page", "book", "film", "video", "second",
                              "minute", "hour", "day", "night", "week", "month", "year", "meter", "metre", "liter", "litre", "gram", "calorie", "degree", "point", "dollar", "patient", "customer")},
       "glasses": "glass", "people": "person", "children": "child", "women": "woman", "men": "man"}


def after_number(written: str, unit: str, language: str) -> str:
    """The unit in the form that goes with the number as it is `written` in the picture ("1", "3,5", "12 000", "2 mln")."""
    first, space, rest = unit.partition(" ")
    digits = re.sub(r"[\s\u202f\u00a0,−+\-]" if language == "en" else r"[\s\u202f\u00a0−+\-]", "", written)
    if language == "en":
        return _EN[first] + space + rest if digits == "1" and first in _EN else unit
    forms = _PL.get(first.lower())
    if language != "pl" or not forms:
        return unit
    if re.fullmatch(r"\d+", digits):
        n = int(digits)
        k = 0 if n == 1 else 1 if n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14) else 2
    else:
        k = 3 if re.fullmatch(r"\d+,\d+", digits) else 2          # "2 mln osób"
    return forms[k] + space + rest


def is_counted(unit: str) -> bool:
    """Does it come only whole: a car, a person, a step?"""
    first = unit.strip().split(" ")[0].lower()
    return first in _THINGS or first in ("cars", "car", "people", "persons", "patients", "customers", "children", "women", "men", "houses", "trees", "books", "tickets", "bacteria", "cells", "atoms")
