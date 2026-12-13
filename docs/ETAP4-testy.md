# Etap 4: testy

Stan na 13.12.2026. Ten dokument opisuje, co i jak przetestowano, jakie błędy znalazły testy
(wszystkie są już poprawione) i co zostaje do sprawdzenia na prawdziwym Azure w Etapie 5.

## 1. Co jest testowane i jak uruchomić

| Poziom | Co sprawdza | Liczba | Uruchomienie |
|---|---|---:|---|
| Domena (`packages/domain`) | Ceny, kwoty w groszach, daty i strefa czasowa, serie, FIFO, CSV, .ics | 45 | `pnpm test` |
| API (`apps/api`) | Wszystkie trasy i serwisy na magazynie w pamięci, uprawnienia każdej trasy, limity prób | 222 | `pnpm test` |
| API z emulatorem Cosmos | Te same operacje na prawdziwej bazie (transakcje, ETag, zapytania) | +8 | `COSMOS_TEST_ENDPOINT=http://localhost:8081 pnpm test` |
| Frontend (`apps/web`) | Formularze, eksport CSV, kalendarz iPhone | 23 | `pnpm test` |
| End-to-end (`e2e/`) | Prawdziwa przeglądarka, zbudowana aplikacja z nagłówkami jak na Azure, prawdziwe API i emulator | 8 + 2 (dostępność) | `pnpm e2e` |
| Pomiar bazy | Liczba i rozmiar operacji Cosmos na typową akcję | 15 akcji | `pnpm --filter @panel/api measure:db` |

Wszystko poza pomiarem bazy uruchamia się automatycznie w GitHub Actions przy każdym PR.

Scenariusze end-to-end:
- Konta: admin zakłada konto, pierwsze logowanie wymusza zmianę hasła, złe hasło, wylogowanie.
- Uprawnienia: admin nie widzi danych korepetytora, korepetytor nie widzi panelu admina.
- Główna ścieżka korepetytora: nowy przedmiot i uczeń, zajęcia cykliczne, oznaczenie,
  płatność FIFO z przedpłatą, raport z eksportem CSV, kalendarz iPhone (.ics).
- Dane: wczytanie demo, kopia JSON i CSV, usunięcie demo, usunięcie wszystkich danych.
- Telefon (Pixel 7): nawigacja dolna, brak poziomego przewijania na każdej stronie.
- Dostępność: automatyczny audyt axe (WCAG 2.2 AA) na każdej stronie i w dialogach,
  w trybie jasnym i ciemnym.

## 2. Błędy znalezione w Etapie 4 (wszystkie poprawione)

1. **Formularz ucznia:** przedmiot dodany „w locie” nie zawsze się zaznaczał (wyścig między
   zapisem a odświeżeniem listy).
2. **Kalendarz:** ostrzeżenie Reacta przy pierwszym wejściu (sposób leniwego ładowania).
3. **Wersja produkcyjna:** polityka CSP blokowała czcionkę ikon kalendarza, więc strzałki
   nawigacji byłyby puste. Wyszło dopiero na buildzie z nagłówkami jak na Azure.
4. **Bezpieczeństwo:** potwierdzenie hasłem (zmiana hasła, usunięcie danych) nie miało limitu
   prób, więc ktoś z przejętą sesją mógł zgadywać hasło. Teraz 5 błędów na 15 minut.
5. **Dostępność:** za słaby kontrast akcentu w trybie ciemnym i przyciemnionych zajęć
   odwołanych (teraz ramka przerywana zamiast przezroczystości), wykres bez opisu dla
   czytników ekranu, niejasna etykieta przycisku dłużnika.
6. **Wydajność przy rosnącej historii:** podsumowanie finansów i pulpit czytały całą historię
   należności i płatności. Po 3 latach pulpit pobierał 5,3 MB z bazy przy każdym wejściu.
   Teraz saldo liczy się z otwartych pozycji (nieopłacone należności, płatności z nadpłatą),
   a miary okresu z dokumentów tego okresu. Logika finansowa bez zmian, testy finansów
   (w tym spójność po danych demo) przechodzą bez zmian.

Przegląd bezpieczeństwa potwierdził dodatkowo: publiczne są tylko 3 trasy (logowanie, health,
kalendarz .ics), każda pozostała zwraca 401 bez sesji i 403 dla złej roli, a każda trasa
zmieniająca dane odrzuca żądanie bez poprawnego nagłówka Origin. `pnpm audit`: brak znanych
podatności w zależnościach.

## 3. Zużycie bazy względem darmowych limitów

Emulator Cosmos nie liczy RU (Microsoft: „Request Units: not yet implemented”), więc skrypt
liczy operacje i ich rozmiar, a RU szacuje **pesymistycznie**: odczyt 1 RU/KB, zapytanie
3 RU + 1 RU/KB wyniku, zapis 10 RU/KB. Prawdziwe zużycie będzie raczej niższe. Czasy są
z emulatora w kontenerze, który jest wolniejszy od usługi w Azure.

Dwa zestawy danych: same dane demo (5 uczniów, 10 tygodni) oraz demo + **3 lata rozliczonej
historii przy ~20 zajęciach tygodniowo** (3168 należności, 791 płatności), czyli górny
realistyczny scenariusz.

| Akcja | RU, demo | RU, 3 lata | Czas, 3 lata |
|---|---:|---:|---:|
| Sprawdzenie sesji (każde żądanie) | 4 | 4 | 12 ms |
| Pulpit | 211 | 949 | 1,2 s |
| Kalendarz: tydzień / miesiąc | 15 / 35 | 15 / 35 | 0,2 s |
| Lista uczniów / profil ucznia | 14 / 6 | 14 / 6 | < 0,1 s |
| Finanse: podsumowanie miesiąca | 45 | 45 | 0,2 s |
| Należności jednego ucznia | 11 | 351 | 0,3 s |
| Oznaczenie zajęć jako przeprowadzone | 51 | 496 | 0,4 s |
| Płatność (FIFO) | 35 | 481 | 0,4 s |
| Raport roczny | 120 | 1428 | 1,2 s |
| Kalendarz iPhone, odświeżenie | 126 | 126 | 0,2 s |
| Pełna kopia JSON | 178 | 2418 | 1,9 s |
| Wczytanie danych demo (jednorazowo) | 6555 | n/d | 3,7 s |

Przed poprawką nr 6, przy 3 latach historii: pulpit 5662 RU i 2,7 s, podsumowanie finansów
2292 RU i 1,5 s.

Wnioski:
- **Przepustowość (1000 RU/s):** zwykłe akcje mieszczą się w limicie nawet w najgorszym
  przypadku. Raport roczny i kopia JSON przy długiej historii mogą chwilowo przekroczyć limit;
  wtedy Cosmos odpowiada „za dużo żądań”, a SDK samo ponawia, więc akcja trwa dłużej,
  ale się udaje i nic nie kosztuje (limit Free Tier jest stały, nie skaluje się płatnie).
  Wczytanie demo (~6,5 tys. RU) potrwa na Azure kilka sekund dłużej z tego samego powodu.
- **Dzienne zużycie:** ok. 100 akcji dziennie + kalendarz iPhone co godzinę to ok. 10–20 tys.
  RU na dobę, przy dostępnych 86 mln. Zapas jest ogromny.
- **Miejsce (25 GB):** ok. 1,5 MB na rok przy 20 zajęciach tygodniowo.
- **Limit 45 s na żądanie w SWA:** najdłuższa zmierzona akcja trwa 3,7 s.
- Co rośnie z historią: należności jednego ucznia, płatność i oznaczanie zajęć (czytają
  historię tego ucznia), raport roczny i pulpit (dane bieżącego roku). To wzrost liniowy
  i umiarkowany; przy obecnych liczbach nie wymaga dalszych zmian.

## 4. Do sprawdzenia w Etapie 5 (prawdziwy Azure)

1. Ciasteczko sesji przez SWA Free (`Set-Cookie`, znane zgłoszenie Azure/static-web-apps
   #760). Wymaga utworzenia darmowego zasobu SWA, tylko za zgodą.
2. Czy SWA przekazuje do API nagłówek `x-azure-clientip` (limit prób logowania liczony po IP).
3. Prawdziwe RU kilku akcji z tabeli wyżej (Cosmos zwraca je w każdej odpowiedzi).
4. Nagłówki bezpieczeństwa i CSP na wdrożonej stronie.
