# Panel Korepetytora: Etap 2, projekt UX/UI

> Status: **propozycja do akceptacji**. Bez kodu aplikacji.
> Makiety (klikalny prototyp, dane przykładowe): [Panel korepetytora: projekt UX/UI](https://claude.ai/artifact/NavPB3wbPMA214JEe3bTA2)
> Podstawa: [Etap 1: architektura](./ETAP1-architektura.md).

## 1. Zasady projektu

1. **Odpowiedź w 3 sekundy.** Pulpit odpowiada na pytania z wymagań bez klikania: ile zarobiłem, kto zalega, co dalej w planie.
2. **Trzy kwoty zawsze nazwane.** „Naliczony” (odbyte zajęcia), „Wpływy” (otrzymane pieniądze), „Prognoza” (zaplanowane zajęcia, wyszarzona i podpisana „to nie są zarobki”). Nigdy samo „Przychód”.
3. **Najczęstsza czynność to jedno kliknięcie.** Oznaczenie zajęć jako przeprowadzonych i zarejestrowanie płatności są dostępne z pulpitu, kalendarza, profilu ucznia i telefonu.
4. **Panel boczny zamiast nowych stron.** Szczegóły zajęć i formularz płatności otwierają się w panelu po prawej (na telefonie jako arkusz od dołu), żeby nie gubić kontekstu.
5. **Spokojny, gęsty, czytelny.** Neutralne tło, jeden kolor akcentu, kolory statusów tylko tam, gdzie niosą informację. Bez gradientów i ozdobników.

## 2. Struktura aplikacji (mapa)

```mermaid
flowchart TD
    L["Logowanie"] --> P["Pulpit"]
    P --> K["Kalendarz<br/>dzień / tydzień / miesiąc"]
    P --> U["Uczniowie (lista)"]
    U --> UP["Profil ucznia<br/>zajęcia · płatności · stawki · notatki"]
    P --> F["Finanse"]
    F --> F1["Należności"]
    F --> F2["Płatności (historia transakcji)"]
    F --> F3["Przedpłaty"]
    P --> R["Raporty"]
    P --> S["Ustawienia"]
    S --> S1["Profil i hasło · sesje"]
    S --> S2["Przedmioty i kolory"]
    S --> S3["Kalendarz iPhone (.ics)"]
    S --> S4["Dane: eksport CSV/JSON · dane demo · usunięcie"]
    S --> S5["Użytkownicy (tylko administrator)"]
    K -. panel .-> LZ["Szczegóły zajęć"]
    F -. panel .-> PL["Nowa płatność"]
```

Adresy URL (do zakładek i udostępniania stanu filtrów): `/`, `/kalendarz?widok=tydzien&data=2026-12-15`, `/uczniowie`, `/uczniowie/:id`, `/finanse/naleznosci?uczen=…&status=…&od=…&do=…`, `/finanse/platnosci`, `/finanse/przedplaty`, `/raporty?rok=2026&miara=naliczony`, `/ustawienia/...`.

## 3. Nawigacja

| Urządzenie | Wzorzec |
|---|---|
| Desktop (≥ 1024 px) | Stały sidebar 232–248 px: logo i nazwa korepetytora, pole „Szukaj lub dodaj… Ctrl K”, Pulpit, Kalendarz, Uczniowie (liczba aktywnych), Finanse (licznik zaległych uczniów), Raporty; na dole Ustawienia i przełącznik motywu |
| Tablet (768–1023 px) | Sidebar zwinięty do ikon z podpowiedziami; rozwija się po kliknięciu |
| Telefon (< 768 px) | Dolny pasek: Pulpit, Kalendarz, **+** (dodaj zajęcia / płatność / ucznia), Uczniowie, Finanse. Raporty i Ustawienia w menu konta |

**Paleta poleceń (Ctrl K / ⌘K):** wyszukiwanie uczniów i szybkie akcje („dodaj zajęcia”, „zarejestruj płatność”, „przejdź do raportu zadłużenia”). Klawiatura: `N` nowe zajęcia, `P` płatność, `T` dziś w kalendarzu, `←/→` poprzedni/następny okres.

## 4. System wizualny

| Token | Jasny | Ciemny | Użycie |
|---|---|---|---|
| Tło | `#F7F7F8` | `#0B0B0F` | Strona |
| Powierzchnia | `#FFFFFF` | `#16161C` | Karty, panele |
| Obramowanie | `#E7E7EA` | `#26262E` | Karty, tabele |
| Tekst | `#18181B` | `#F4F4F5` | Treść |
| Tekst pomocniczy | `#71717A` | `#A1A1AA` | Etykiety (kontrast ≥ 4.5:1) |
| Akcent | `#4F46E5` | `#818CF8` | Przyciski główne, aktywna nawigacja, „Naliczony” |
| Wpływy | `#A5B4FC` | `#6366F1` | Drugi słupek wykresu |
| Zaległość | `#9A3412` na `#FFEDD5` | `#FDBA74` | Kwoty do zapłaty, „Częściowo” |
| Nieopłacone | `#9F1239` na `#FFE4E6` | `#FDA4AF` | Status należności |
| Opłacone | `#115E59` na `#CCFBF1` | `#5EEAD4` | Status należności |

- **Przedmioty** mają własne kolory (wybierane w ustawieniach, domyślnie z palety o różnej jasności), używane w kalendarzu i raportach.
- **Statusy nigdy tylko kolorem:** każdy ma etykietę tekstową; odwołane zajęcia dodatkowo obramowanie przerywane i przekreślenie.
- **Typografia:** Inter; skala 12 / 13 / 14 / 15 / 20 / 24 px; liczby z `font-variant-numeric: tabular-nums`, żeby kwoty w kolumnach się wyrównywały.
- **Kształt:** promień 8 px (kontrolki), 12 px (karty); odstępy w siatce 4 px; cienie tylko na elementach unoszących się (menu, panel na telefonie).
- **Ruch:** 150–200 ms dla paneli i zmian stanu; respektowanie `prefers-reduced-motion`.
- **Motyw:** systemowy domyślnie, przełącznik w sidebarze, zapamiętany na urządzeniu.
- **Ikony:** Lucide (spójny, liniowy zestaw, licencja ISC).

## 5. Moduły

### 5.1 Pulpit (makieta „Pulpit”)

Kolejność od góry, bo tak wygląda kolejność pytań korepetytora:

1. Nagłówek: data, powitanie, **filtr okresu** (Ten miesiąc / Poprzedni / Kwartał / Rok / Własny…), przycisk „Dodaj zajęcia”.
2. **Przypomnienie** „N zajęć z przeszłości nie ma statusu” (tylko gdy N > 0), z linkiem do szybkiego oznaczania.
3. Cztery karty główne: **Naliczony** (z porównaniem do poprzedniego miesiąca), **Wpływy** (w tym przedpłaty), **Do zapłaty** (liczba uczniów, link do raportu), **Prognoza** na 4 tygodnie (wyszarzona).
4. Pięć małych kart: przeprowadzone zajęcia, godziny, zaplanowane, odwołane (w tym płatne), aktywni uczniowie.
5. **Wykres miesięczny**: słupki naliczony vs wpływy, bieżący miesiąc z przerywaną częścią prognozy; podpowiedź z kwotami po najechaniu/dotknięciu.
6. **Najbliższe zajęcia** (5) z kolorem przedmiotu i ceną.
7. **Kto zalega** (tabela z sumą) i **Ostatnie aktywności** (płatności, zmiany statusów, nowi uczniowie).

Filtr okresu zmienia karty i tabelę zaległości; wykres zawsze pokazuje rok, z zaznaczonym wybranym okresem.

### 5.2 Uczniowie

- **Lista:** wyszukiwarka, filtry (aktywni/nieaktywni/archiwum, przedmiot, „z zaległością”), kolumny: uczeń, przedmioty, najbliższe zajęcia, zaległość, przedpłata. Wiersz klikalny.
- **Profil (makieta „Profil ucznia”):** nagłówek z kontaktem (telefon i e-mail jako linki `tel:`/`mailto:`), status, akcje (Edytuj, Archiwizuj, Zarejestruj płatność); karty: przychód łącznie, zaległość, przedpłata, godziny i średnia stawka; **Przedmioty i stawki** (osobno dla każdego przedmiotu), preferowane terminy, seria cykliczna, notatki; zakładki **Zajęcia** i **Płatności** (z informacją, na co płatność została rozliczona).
- **Formularz ucznia** (panel): imię i nazwisko, telefon, e-mail, przedmioty ze stawką i domyślnym czasem, preferowane dni i godziny (wybór slotów), data rozpoczęcia, status, notatki. Opcja „od razu dodaj zajęcia cykliczne”.
- **Archiwizacja** zamiast usuwania; trwałe usunięcie danych osobowych (anonimizacja) ukryte w „Więcej”, z wpisaniem imienia ucznia jako potwierdzeniem.

### 5.3 Kalendarz (makieta „Kalendarz”)

- Widoki **dzień / tydzień / miesiąc**; na telefonie domyślnie **lista dnia** z przewijaniem dni.
- Godziny pracy 8:00–21:00 (konfigurowalne), kolor przedmiotu, ikona ↻ dla serii, odwołane z przekreśleniem.
- **Dodawanie:** klik w pusty slot lub „+”. Formularz podpowiada stawkę z pary uczeń + przedmiot i liczy cenę na żywo („330,00 zł = 220 zł/h × 90 min”); „Zmień cenę” odblokowuje ręczną kwotę.
- **Zajęcia cykliczne:** przełącznik „Powtarzaj” → co tydzień / co 2 tygodnie, dni, do kiedy (data lub liczba zajęć). Przed zapisem podgląd liczby wystąpień i ewentualnych konfliktów.
- **Konflikty:** czerwony baner w panelu z nazwą kolidujących zajęć i godzinami; kafelek w siatce dostaje czerwone obramowanie. Zapis jest możliwy po świadomym potwierdzeniu.
- **Statusy:** Zaplanowane / Przeprowadzone / Odwołane / Niezrealizowane. Przy „Odwołane” i „Niezrealizowane” pojawia się **wymagane pytanie „Czy te zajęcia są płatne?”** (pełna kwota / inna kwota / bez opłaty), zgodnie z decyzją, że to wybór za każdym razem.
- **Edycja serii:** przy zapisie wybór „Tylko tych zajęć” / „Tych i następnych”; usuwanie analogicznie.
- Przeciąganie (desktop) zmienia termin z tym samym pytaniem o zakres zmian dla serii.

### 5.4 Finanse (makieta „Finanse”)

- Karty okresu: naliczone, otrzymane, do zapłaty, przedpłaty.
- Zakładki: **Należności** (domyślnie filtr „nieopłacone i częściowo”), **Płatności** (historia transakcji z rozbiciem alokacji, storno), **Przedpłaty** (saldo per uczeń).
- Filtry: uczeń, okres, status, przedmiot; stan filtrów w adresie URL. **Eksport CSV** eksportuje to, co widać po filtrach.
- **Nowa płatność (panel):** uczeń, kwota, data, metoda (przelew / gotówka / BLIK / inna). Pod spodem **podgląd rozliczenia na żywo** od najstarszych należności z oznaczeniem, które staną się „Opłacone”, a które „Częściowo”, oraz kwota nadwyżki, która trafi do przedpłaty. „Wybierz ręcznie” pozwala zaznaczyć konkretne zajęcia i kwoty. W makiecie można przełączać kwotę 200 / 400 / 600 zł, żeby zobaczyć te trzy przypadki.
- Raport zadłużenia: tabela uczniów z liczbą nieopłaconych zajęć, najstarszą datą i kwotą; z każdego wiersza „Zarejestruj płatność” z wypełnionym uczniem.

### 5.5 Raporty (makieta „Raporty”)

- Przełącznik miary **Naliczony / Wpływy** i rok.
- Karty roku: naliczony (z porównaniem do poprzedniego roku), godziny, **średnio za godzinę**, odwołane (w tym płatne).
- Wykresy: porównanie miesięcy rok do roku, podział **według przedmiotów** (kwota, godziny, udział), godziny miesięcznie, **według uczniów** (poziome słupki, klik otwiera profil), zestawienie zaległości (link do Finansów).
- Interaktywność: podpowiedzi z kwotami, kliknięcie miesiąca filtruje pozostałe wykresy do tego miesiąca, eksport CSV danych wykresu.
- Wykresy w implementacji: Recharts z tymi samymi kolorami, dostępne opisy (`aria-label`) i tabela danych pod wykresem do odczytu przez czytniki ekranu.

### 5.6 Ustawienia

- **Konto:** nazwa wyświetlana, zmiana hasła, aktywne sesje z „Wyloguj z innych urządzeń”.
- **Przedmioty:** nazwa i kolor.
- **Kalendarz iPhone:** link `webcal://` i kod QR, przełączniki prywatności (pełne nazwisko, notatki), „Wygeneruj nowy adres”, krótka instrukcja dla iPhone'a.
- **Dane:** eksport JSON (pełna kopia) i CSV; **dane demonstracyjne** („Wczytaj” / „Usuń dane demo”, usuwa tylko oznaczone jako demo); usunięcie konta.
- **Preferencje:** domyślny czas zajęć, godziny widoczne w kalendarzu, motyw.
- **Użytkownicy** (widoczne tylko dla administratora): lista kont, „Dodaj konto” (login, nazwa, hasło tymczasowe), reset hasła, blokada. Administrator nie widzi danych uczniów korepetytora.

### 5.7 Logowanie

Prosty ekran: login, hasło, „Zaloguj”. Bez rejestracji i bez „Zapomniałem hasła” (reset robi administrator; komunikat „Skontaktuj się z administratorem”). Po pierwszym logowaniu wymuszona zmiana hasła z miernikiem siły.

## 6. Telefon (makieta „Telefon”, motyw ciemny)

- Pulpit skrócony do 4 kart (2×2), przypomnienia o statusach i listy **Dziś** z dużymi przyciskami „Przeprowadzone” / „Odwołane…” (cel dotyku ≥ 44 px). W makiecie „Przeprowadzone” można przełączyć.
- Panele boczne stają się arkuszami od dołu; tabele zmieniają się w listy kart.
- Formularze z odpowiednimi klawiaturami (`inputmode="decimal"` dla kwot, `tel` dla telefonu).
- Aplikację można dodać do ekranu głównego (manifest PWA: ikona, nazwa, pełny ekran). Bez trybu offline w pierwszej wersji.

## 7. Stany i komunikaty

| Stan | Zachowanie |
|---|---|
| Ładowanie | Szkielety (skeleton) w kształcie kart i tabel; bez pełnoekranowych spinnerów |
| Zimny start API (kilka sekund) | Po 1,5 s napis „Uruchamiam serwer…” w szkielecie; automatyczne ponowienie |
| Pusto | Konkretna podpowiedź z akcją, np. „Nie masz jeszcze uczniów. Dodaj pierwszego albo wczytaj dane demo.” |
| Błąd zapisu | Komunikat przy formularzu, dane w formularzu zostają; przy konflikcie wersji „Dane zmieniły się na innym urządzeniu. Odśwież.” |
| Sukces | Krótki toast z „Cofnij” dla operacji odwracalnych (zmiana statusu, alokacja) |
| Operacje nieodwracalne | Dialog z nazwą obiektu; anonimizacja wymaga wpisania imienia |

## 8. Formaty i język

- Kwoty: `1 980,00 zł` (spacja niełamiąca jako separator tysięcy). Na wąskich kartach telefonu bez groszy, gdy są zerowe.
- Daty: `DD.MM.YYYY`; dni tygodnia skrótem (`pon`, `wt`…); godziny 24 h.
- Teksty w plikach i18n (`pl.json`), bez sklejania zdań w kodzie (liczba mnoga przez ICU: „1 zajęcia / 2 zajęcia / 5 zajęć”).
- Słownik pojęć w interfejsie: **Naliczony**, **Wpływy**, **Prognoza**, **Do zapłaty**, **Przedpłata**, **Należność**, **Przeprowadzone / Odwołane / Niezrealizowane / Zaplanowane**, **Opłacone / Częściowo / Nieopłacone**.

## 9. Dostępność

Kontrast WCAG AA w obu motywach, pełna obsługa klawiatury (fokus widoczny, panel zamykany `Esc`, pułapka fokusu w dialogach), prawdziwe `<button>`/`<a>`/`<label>`, statusy z tekstem, wykresy z opisem i tabelą danych, `prefers-reduced-motion`.

## 10. Uwagi do makiet

- Dane w makietach są przykładowe i spójne między ekranami (te same kwoty zaległości na pulpicie, w finansach i w profilu).
- Makiety pokazują kluczowe ekrany. Lista uczniów, ustawienia i logowanie są opisane wyżej i powstaną w tym samym stylu w Etapie 3.
- Imię korepetytora „Marek Nowak” jest wymyślone na potrzeby makiet.

## 11. Pytania do Ciebie

1. Czy kolejność i zawartość pulpitu odpowiada temu, co Twój kolega chce widzieć najpierw? Czy coś usunąć lub dodać?
2. Godziny widoczne w kalendarzu: czy 8:00–21:00 jest dobre, czy kolega prowadzi zajęcia też wcześniej/później lub w weekendy rano?
3. Kolor akcentu (indygo) i ogólny styl: akceptujesz, czy wolisz inny kolor przewodni?
4. Czy instalacja na ekranie telefonu (PWA) jest przydatna, skoro i tak będzie subskrybowany kalendarz?

**Prośba o akceptację:** proszę o akceptację projektu UX/UI (lub uwagi do makiet, można je zostawiać jako komentarze bezpośrednio na makietach) przed rozpoczęciem Etapu 3 (implementacja).
