# Panel Korepetytora: Etap 1, analiza i architektura

> Status: **decyzje z 13.12.2026 wprowadzone (sekcja 15), czeka na akceptację przed Etapem 2**. Ten dokument nie zawiera kodu i niczego nie tworzy w Azure.
> Data weryfikacji limitów Azure: 12.12.2026 (źródła na końcu dokumentu).
> Aktualizacja 13.12.2026: logowanie zmienione na własne konta (login + hasło), sekcja 9.1; dodany subskrybowany kalendarz dla iPhone'a, sekcja 7.5; wprowadzone odpowiedzi Kuby (stawki per przedmiot, przedpłaty, zachowanie historii, sesja 30 dni).

## Spis treści

1. [Podsumowanie (TL;DR)](#1-podsumowanie-tldr)
2. [Analiza wymagań](#2-analiza-wymagań)
3. [Rekomendowany stack](#3-rekomendowany-stack)
4. [Architektura](#4-architektura)
5. [Model danych](#5-model-danych)
6. [Logika finansowa](#6-logika-finansowa)
7. [Kalendarz i zajęcia cykliczne](#7-kalendarz-i-zajęcia-cykliczne)
8. [Przepływ danych](#8-przepływ-danych)
9. [Bezpieczeństwo](#9-bezpieczeństwo)
10. [Hosting na Azure: analiza kosztów](#10-hosting-na-azure-analiza-kosztów)
11. [Zabezpieczenia przed kosztami](#11-zabezpieczenia-przed-kosztami)
12. [Ryzyka i ograniczenia](#12-ryzyka-i-ograniczenia)
13. [Alternatywa poza Azure](#13-alternatywa-poza-azure)
14. [Plan kolejnych etapów](#14-plan-kolejnych-etapów)
15. [Pytania do Ciebie i prośba o akceptację](#15-pytania-do-ciebie-i-prośba-o-akceptację)
16. [Źródła](#16-źródła)

---

## 1. Podsumowanie (TL;DR)

| Obszar | Rekomendacja |
|---|---|
| Hosting | **Azure Static Web Apps, plan Free** (frontend + API w jednym zasobie) |
| API | **Zarządzane Azure Functions** wbudowane w Static Web Apps (Node.js 22, TypeScript) |
| Baza danych | **Azure Cosmos DB for NoSQL z Free Tier** (wybrana 13.12.2026) (1000 RU/s i 25 GB za darmo, bezterminowo), przepustowość ustawiona na sztywno na 1000 RU/s |
| Frontend | **React + TypeScript + Vite** (SPA), Tailwind CSS + shadcn/ui, Recharts, FullCalendar |
| Logowanie | **Własne logowanie: nazwa użytkownika + hasło**. Konta zakłada wyłącznie administrator (Kuba), bez publicznej rejestracji; korepetytor (kolega Kuby) dostaje konto od administratora. Hasła haszowane Argon2id, sesja w ciasteczku HttpOnly (sekcja 9.1) |
| CI/CD | GitHub Actions (oficjalna akcja wdrożeniowa Static Web Apps) |
| Koszt miesięczny | **0 zł** przy założonym obciążeniu, z twardymi limitami zamiast rozliczania nadwyżek |

Baza danych: **wybrany Cosmos DB** (decyzja z 13.12.2026). Uzasadnienie: Cosmos DB to jedyna opcja w Azure, która jest jednocześnie bezterminowo darmowa, zawsze dostępna (bez usypiania) i technicznie nie może wygenerować kosztu za ruch: po przekroczeniu przepustowości zapytania są spowalniane, a nie dopłacane. Cenę za to płacimy w kodzie: spójność finansową (relacje, transakcje) pilnuje warstwa domenowa i testy, a nie silnik SQL. Szczegóły i uczciwe porównanie są w sekcji 10.4.

---

## 2. Analiza wymagań

### 2.1 Pytania, na które aplikacja ma odpowiadać w kilka sekund

| Pytanie korepetytora | Skąd bierzemy odpowiedź |
|---|---|
| Ile zarobiłem w tym / poprzednim miesiącu? | Dwie liczby: **przychód naliczony** (należności za odbyte zajęcia) i **wpływy** (faktycznie otrzymane płatności) |
| Kto jest mi winien pieniądze? | Suma nieopłaconych części należności, per uczeń |
| Kiedy mam kolejne zajęcia? | Zajęcia o statusie „zaplanowane” od teraz |
| Ilu mam aktywnych uczniów? | Uczniowie ze statusem „aktywny” |
| Ile godzin przeprowadziłem? | Suma czasu zajęć „przeprowadzonych” w okresie |
| Jakie zajęcia odwołano? | Zajęcia „odwołane” w okresie, z informacją czy płatne |
| Ile mogę zarobić w kolejnych tygodniach? | **Prognoza**: zaplanowane zajęcia × cena, wyraźnie oddzielona od zarobków |

### 2.2 Kluczowe obserwacje

1. **Trzy różne „kwoty”, których nie wolno mieszać:** prognoza (zaplanowane), przychód naliczony (należności), wpływy (płatności). Każdy widok i raport musi jasno mówić, którą pokazuje.
2. **Należność jest osobnym bytem, a nie polem zajęć.** Dzięki temu płatność może pokryć wiele zajęć, a zajęcia mogą być opłacane w ratach.
3. **Cena jest „zamrażana” w chwili utworzenia zajęć.** Zmiana stawki ucznia nie może zmieniać historii.
4. **Zajęcia cykliczne i strefa czasowa:** „każdy wtorek o 17:00” oznacza 17:00 czasu warszawskiego także po zmianie czasu letniego/zimowego. Nie można tego liczyć jako „co 7 × 24 h w UTC”.
5. **Skala jest mała** (jeden korepetytor to typowo 10–40 uczniów i do ~2000 zajęć rocznie), ale architektura ma pozwolić na wielu korepetytorów bez przepisywania.
6. **Dane osobowe (RODO)** i dane finansowe: wymagane logowanie, izolacja danych, eksport i usuwanie.

### 2.3 Wymagania niefunkcjonalne

- Koszt 0 zł/mies., bez ryzyka niekontrolowanych opłat.
- Trwałość danych (baza, kopie zapasowe, eksport).
- Czas ładowania dashboardu poniżej ~1 s po „rozgrzaniu”, akceptowalny „zimny start” kilka sekund.
- Responsywność (telefon to realny scenariusz: sprawdzenie planu przed zajęciami).
- Polski interfejs z możliwością dodania kolejnych języków; PLN, Europe/Warsaw, DD.MM.YYYY.

---

## 3. Rekomendowany stack

### 3.1 Frontend

| Element | Wybór | Uzasadnienie |
|---|---|---|
| Framework | **React 19 + TypeScript + Vite** (SPA) | Cała aplikacja jest za logowaniem, więc SSR i SEO z Next.js nic nie dają. Statyczny build mieści się w planie Free bez ograniczeń „hybrydowego” Next.js na Static Web Apps (preview, limity rozmiaru). Prostsze, szybsze buildy. |
| Routing | **TanStack Router** | Typowane ścieżki i parametry (np. filtry okresu w URL, które da się udostępnić/zakładkować). |
| Dane z API | **TanStack Query** | Cache, odświeżanie, optymistyczne aktualizacje, obsługa błędów i ponowień (ważne przy zimnym starcie API). |
| UI | **Tailwind CSS v4 + shadcn/ui** (Radix) | Nowoczesny, minimalistyczny wygląd w stylu Linear/Stripe, pełna kontrola nad kodem komponentów, dostępność (a11y) z Radix, łatwy jasny/ciemny motyw. |
| Wykresy | **Recharts** (przez komponenty chart z shadcn/ui) | Interaktywne tooltipy, spójne z motywem, wystarczające dla wykresów miesięcznych i porównań. |
| Kalendarz w aplikacji | **FullCalendar** (wersja standardowa, licencja MIT) | Gotowe widoki dzień/tydzień/miesiąc, przeciąganie zajęć, polska lokalizacja. Płatne wtyczki „premium” (widoki zasobów) nie są potrzebne. |
| Formularze | **React Hook Form + Zod** | Te same schematy Zod walidują dane w przeglądarce i w API. |
| Daty | **date-fns + @date-fns/tz** | Operacje na czasie lokalnym Europe/Warsaw, format DD.MM.YYYY. |
| Kalendarz iPhone (.ics) | **ical-generator** (MIT) | Generowanie subskrybowanego kalendarza iCalendar (RFC 5545), sekcja 7.5. |
| Cykliczność | **rrule** (RFC 5545) | Standardowy zapis reguł („co tydzień we wtorek”), znany z kalendarzy Google/Outlook. |
| i18n | **i18next + react-i18next** | Teksty w plikach `pl.json`; kolejne języki to nowy plik. Kwoty i daty przez `Intl` z locale `pl-PL`. |
| Animacje | **Motion** (dawniej Framer Motion), oszczędnie | Subtelne przejścia; respektuje `prefers-reduced-motion`. |

### 3.2 Backend

| Element | Wybór | Uzasadnienie |
|---|---|---|
| Runtime | **Azure Functions v4, Node.js 22, TypeScript** jako zarządzane API Static Web Apps | Jedyny backend dostępny w planie Free SWA (własne Function App, App Service, Container Apps wymagają planu Standard). Node 22 jest wspierany bez daty końca wsparcia. Ten sam język co frontend, wspólne typy. |
| Walidacja | **Zod** (współdzielony pakiet) | Każde wejście do API walidowane po stronie serwera, niezależnie od frontendu. |
| Dostęp do bazy | **@azure/cosmos** (oficjalny SDK) + warstwa repozytoriów | Zapytania wyłącznie parametryzowane, partycja zawsze ustalana po stronie serwera. |
| Logika domenowa | Osobny pakiet `domain` bez zależności od Azure | Obliczenia finansowe, alokacje płatności, generowanie zajęć cyklicznych testowane jednostkowo, niezależnie od bazy. |

### 3.3 Narzędzia i jakość

- **pnpm workspaces** (monorepo): `apps/web`, `apps/api`, `packages/domain`, `packages/schemas`.
- **Vitest** (testy jednostkowe, szczególnie finanse i cykliczność), **Playwright** (E2E i responsywność).
- **ESLint + Prettier**, `strict` TypeScript.
- Lokalnie: **SWA CLI** (emuluje routing `/api` i nagłówki platformy) + **emulator Cosmos DB** (Docker) lub osobna darmowa baza deweloperska.
- **GitHub Actions**: lint, testy, build, wdrożenie; podglądy (preview environments) dla pull requestów.

### 3.4 Dlaczego nie inne popularne opcje

- **Next.js**: świetny, ale tu jego przewagi (SSR, SEO, Server Actions) są nieistotne, a na SWA Free generuje dodatkowe ograniczenia. Gdyby kiedyś potrzebny był SSR, łatwiej będzie zmienić hosting niż teraz płacić złożonością.
- **Prisma/ORM**: nie wspiera dobrze Cosmos DB for NoSQL. Przy wariancie B (Azure SQL) wybrałbym Drizzle ORM lub Prisma.
- **Funkcja „Database connections” w SWA**: Microsoft ją wycofał (deprecjacja od 30.11.2025), więc nie bierzemy jej pod uwagę.

---

## 4. Architektura

### 4.1 Diagram komponentów

```mermaid
flowchart LR
    U["Korepetytor<br/>(przeglądarka: desktop / telefon)"]

    subgraph SWA["Azure Static Web Apps (plan Free)"]
        CDN["Statyczny frontend<br/>React SPA (globalny CDN)"]
        API["Zarządzane Azure Functions<br/>/api/* (Node 22, TS)<br/>w tym /api/auth/* (login, sesje)"]
    end

    subgraph DATA["Azure Cosmos DB for NoSQL (Free Tier)"]
        DB[("Baza 'panel'<br/>współdzielone 1000 RU/s")]
    end

    GH["GitHub<br/>repo + Actions"]

    U -->|HTTPS| CDN
    U -->|"fetch /api + ciasteczko sesji (HttpOnly)"| API
    API -->|SDK, zapytania parametryzowane| DB
    GH -->|CI/CD: build + deploy| SWA
```

### 4.2 Warstwy w API

```mermaid
flowchart TB
    H["HTTP handler (Functions)<br/>routing, statusy, CSV"] --> MW["Middleware<br/>sesja z ciasteczka → użytkownik → tenant → walidacja Zod"]
    MW --> S["Serwisy aplikacyjne<br/>LessonService, PaymentService, ReportService..."]
    S --> D["Domena (czysty TS)<br/>ceny, należności, alokacje, rrule, raporty"]
    S --> R["Repozytoria<br/>Cosmos: zawsze z tenantId jako kluczem partycji"]
    R --> C[("Cosmos DB")]
```

Zasady:
- **Handler nie zawiera logiki biznesowej.** Logika finansowa żyje w pakiecie `domain` i jest testowana bez bazy.
- **`tenantId` nigdy nie pochodzi od klienta.** Middleware ustala go z tożsamości zalogowanego użytkownika.
- **Jedno API, jeden kontrakt**: schematy Zod generują typy dla frontendu i walidują wejście w API.

### 4.3 Wielu użytkowników w przyszłości (multi-tenant)

- Każdy dokument ma `tenantId` (tenant = jeden korepetytor / „gabinet”).
- `tenantId` jest **kluczem partycji** w Cosmos DB, więc zapytania jednego najemcy fizycznie nie widzą danych drugiego.
- Konto użytkownika (`user`) wskazuje tenant i rolę (`admin` = Kuba, zarządza kontami; `owner` = korepetytor, czyli kolega Kuby; w przyszłości np. `assistant`, `viewer`).
- Na start: jeden tenant, jeden użytkownik. Dodanie kolejnego korepetytora to nowy tenant i nowe konto założone przez administratora, bez zmian w schemacie.

---

## 5. Model danych

### 5.1 Fizyczny układ w Cosmos DB

Jedna baza `panel` z **przepustowością współdzieloną 1000 RU/s** (cała darmowa pula) i dwoma kontenerami:

| Kontener | Klucz partycji | Zawartość | Po co osobno |
|---|---|---|---|
| `tenantData` | `/tenantId` | Wszystkie dane biznesowe najemcy (uczniowie, zajęcia, serie, należności, płatności, aktywności, ustawienia) | Wszystkie dane jednego korepetytora w jednej partycji logicznej → **transakcje atomowe** (TransactionalBatch) między płatnością a należnościami |
| `auth` | `/pk` | Konta użytkowników (`pk = user:<login>`), sesje (`pk = session:<hash tokenu>`), liczniki nieudanych logowań (`pk = throttle:<klucz>`), tokeny kalendarza iPhone (`pk = calfeed:<hash tokenu>`). Włączony TTL, więc wygasłe sesje i liczniki usuwają się same | Dane logowania oddzielone od danych biznesowych; login jako klucz partycji gwarantuje unikalność nazwy użytkownika |

Każdy dokument w `tenantData` ma pole `type` (`student`, `lesson`, `series`, `charge`, `payment`, `activity`, `subject`, `settings`), `id` (UUID v7, sortowalny w czasie), `createdAt`, `updatedAt`, `_etag` (współbieżność optymistyczna).

Limit partycji logicznej w Cosmos DB to 20 GB. Szacunek: ~1 KB na dokument, ~2000 zajęć + ~2000 należności + ~800 płatności rocznie to około 5 MB/rok. Limit nie stanowi problemu.

### 5.2 Model logiczny

```mermaid
erDiagram
    TENANT ||--o{ USER : "ma konta"
    USER ||--o{ SESSION : "ma sesje"
    TENANT ||--o{ STUDENT : "ma uczniów"
    TENANT ||--o{ SUBJECT : "ma przedmioty"
    STUDENT ||--o{ LESSON_SERIES : "ma serie"
    STUDENT ||--o{ LESSON : "ma zajęcia"
    LESSON_SERIES ||--o{ LESSON : "generuje wystąpienia"
    SUBJECT ||--o{ LESSON : "dotyczy"
    LESSON ||--o| CHARGE : "generuje należność"
    STUDENT ||--o{ CHARGE : "jest winien"
    STUDENT ||--o{ PAYMENT : "wpłaca"
    PAYMENT ||--o{ ALLOCATION : "dzieli się na"
    ALLOCATION }o--|| CHARGE : "pokrywa"
    TENANT ||--o{ ACTIVITY : "dziennik zdarzeń"
```

### 5.3 Encje i pola

Kwoty są przechowywane jako **liczby całkowite w groszach** (`amountGr: 12000` = 120,00 zł). Nigdy jako liczby zmiennoprzecinkowe.
Czas: chwile w **UTC (ISO 8601)** + strefa najemcy (`Europe/Warsaw`) do obliczeń lokalnych. Daty kalendarzowe (np. `startDate` ucznia) jako `YYYY-MM-DD`.

**Tenant / Settings**
| Pole | Opis |
|---|---|
| `name` | Nazwa (np. „Korepetycje z matematyki”) |
| `currency` | `PLN` |
| `timeZone` | `Europe/Warsaw` |
| `locale` | `pl-PL` |
| `defaultLessonMinutes` | Domyślny czas zajęć |
| `seriesHorizonWeeks` | Na ile tygodni do przodu generować zajęcia cykliczne (domyślnie 12) |

**User** (`auth`)
| Pole | Opis |
|---|---|
| `id`, `pk` | `pk = user:<login znormalizowany do małych liter>` (unikalność loginu) |
| `login`, `displayName` | Nazwa użytkownika i nazwa wyświetlana |
| `passwordHash` | Argon2id w formacie PHC (zawiera sól i parametry) |
| `mustChangePassword` | `true` po założeniu konta lub resecie przez administratora |
| `tenantId`, `role` | Najemca i rola (`admin`, `owner`) |
| `status` | `active` / `disabled` |
| `failedLogins`, `lockedUntil?` | Ochrona przed zgadywaniem hasła |
| `passwordChangedAt`, `lastLoginAt` | Audyt; zmiana hasła unieważnia starsze sesje |

**Session** (`auth`)
| Pole | Opis |
|---|---|
| `pk` | `session:<SHA-256 tokenu>`: w bazie nie ma samego tokenu, więc wyciek bazy nie pozwala przejąć sesji |
| `userId`, `tenantId` | |
| `createdAt`, `lastSeenAt`, `expiresAt` | Wygasanie po bezczynności i bezwzględne |
| `ttl` | Automatyczne usunięcie przez Cosmos |
| `userAgent` | Do listy „aktywne sesje” i wylogowania z innych urządzeń |

**Student**
| Pole | Opis |
|---|---|
| `firstName`, `lastName` | Imię i nazwisko |
| `phone`, `email` | Kontakt (opcjonalne, walidowane) |
| `subjectRates[]` | **Stawki per przedmiot**: `{ subjectId, hourlyRateGr, defaultLessonMinutes? }`, np. biologia 18000 gr/h, chemia 22000 gr/h |
| `defaultSubjectId` | Przedmiot podpowiadany przy dodawaniu zajęć |
| `defaultLessonMinutes` | Indywidualny czas zajęć |
| `preferredSlots[]` | `{ weekday: 1–7, from: "16:00", to: "19:00" }` |
| `startDate` | Data rozpoczęcia współpracy |
| `status` | `active` / `inactive` |
| `notes` | Notatki (tekst, renderowany bezpiecznie) |
| `rateHistory[]` | `{ subjectId, hourlyRateGr, validFrom }` do wglądu; ceny zajęć i tak są zamrażane |
| `archivedAt` | „Usunięcie” ucznia w interfejsie to archiwizacja: znika z list, historia zajęć i finansów zostaje (decyzja Kuby) |
| `anonymizedAt?` | Trwałe usunięcie danych osobowych na żądanie (RODO): dane kontaktowe i notatki są kasowane, imię zastępowane np. „Uczeń #12”, kwoty i daty zostają, więc historia przychodów się nie zmienia |

Pola wyliczane (nie przechowywane, liczone przez API): łączny przychód naliczony, łączne wpływy, aktualne zadłużenie, nadpłata (saldo kredytu), liczba godzin.

**Subject**: `name`, `color` (kolor w kalendarzu i na wykresach).

**LessonSeries** (seria cykliczna)
| Pole | Opis |
|---|---|
| `studentId`, `subjectId` | |
| `rrule` | Np. `FREQ=WEEKLY;BYDAY=TU` (opcjonalnie `INTERVAL=2` dla „co dwa tygodnie”) |
| `localStartTime` | `17:00` (czas lokalny, nie UTC!) |
| `durationMinutes` | |
| `startDate`, `endDate?` / `count?` | Zakres serii |
| `generatedUntil` | Do którego dnia wygenerowano wystąpienia |
| `status` | `active` / `ended` |

**Lesson** (pojedyncze zajęcia, także wystąpienie serii)
| Pole | Opis |
|---|---|
| `studentId`, `subjectId`, `seriesId?` | |
| `occurrenceDate?` | Data wystąpienia w serii (klucz idempotencji: `seriesId + occurrenceDate`) |
| `startsAt`, `endsAt` | UTC |
| `durationMinutes` | |
| `hourlyRateGrSnapshot` | Stawka ucznia **dla przedmiotu tych zajęć** w chwili utworzenia |
| `priceGr` | Cena zajęć = `round(stawka × minuty / 60)`. Cena zawsze wynika ze stawki (decyzja Kuby); ręczna zmiana dla pojedynczych zajęć zostaje jako wyjątek z wymagań (np. rabat) |
| `priceOverridden` | Czy cena była zmieniona ręcznie |
| `status` | `planned` (zaplanowane), `completed` (przeprowadzone), `cancelled` (odwołane), `no_show` (niezrealizowane) |
| `cancellation?` | `{ by: "student" \| "tutor", reason, billable: boolean, billableAmountGr? }` |
| `detachedFromSeries` | Wystąpienie edytowane ręcznie, seria go nie nadpisuje |
| `notes` | |
| `chargeId?` | Powiązana należność |

**Charge** (należność)
| Pole | Opis |
|---|---|
| `studentId`, `lessonId?` | Należność zwykle wynika z zajęć; możliwa też ręczna (np. materiały) |
| `amountGr` | Kwota należności |
| `accrualDate` | Data naliczenia = data zajęć (do przychodu naliczonego) |
| `paidGr` | Suma alokacji (zdenormalizowana, aktualizowana atomowo z płatnością) |
| `status` | Wyliczany: `unpaid` (`paidGr = 0`), `partial` (`0 < paidGr < amountGr`), `paid` (`paidGr = amountGr`) |
| `source` | `lesson_completed` / `lesson_cancelled_billable` / `lesson_no_show` / `manual` |
| `voidedAt?`, `voidReason?` | Unieważnienie zamiast usuwania (ślad audytowy) |

**Payment** (płatność)
| Pole | Opis |
|---|---|
| `studentId` | |
| `amountGr` | Kwota wpłaty (> 0) |
| `receivedOn` | Data otrzymania (do wpływów) |
| `method` | `cash` / `transfer` / `blik` / `other` |
| `note` | |
| `allocations[]` | `{ chargeId, amountGr }`, osadzone w dokumencie płatności |
| `unallocatedGr` | Nadpłata (kredyt ucznia), wyliczana: `amountGr − Σ allocations` |
| `voidedAt?` | Storno płatności (np. pomyłka) |

**Activity** (ostatnie aktywności / dziennik audytu): `kind` (np. `payment.created`, `lesson.completed`), `entityRef`, `summary`, `at`, `actorUserId`. Opcjonalnie TTL (np. 2 lata) dla starych wpisów.

### 5.4 Indeksy i zapytania

Polityka indeksowania w `tenantData` ograniczona do pól używanych w filtrach (`type`, `studentId`, `startsAt`, `status`, `accrualDate`, `receivedOn`), co obniża koszt zapisów w RU. Typowe zapytania zawsze w jednej partycji (`tenantId`), więc są tanie.

---

## 6. Logika finansowa

To serce aplikacji, dlatego opisuję reguły wprost. Każda z nich będzie miała testy jednostkowe w Etapie 4.

### 6.1 Trzy miary pieniędzy

| Miara | Definicja | Gdzie widoczna |
|---|---|---|
| **Przychód naliczony** | Σ `charge.amountGr` (nieunieważnionych) z `accrualDate` w okresie | Dashboard, raporty |
| **Wpływy (otrzymane)** | Σ `payment.amountGr` (nieunieważnionych) z `receivedOn` w okresie | Dashboard, raporty |
| **Prognoza** | Σ `lesson.priceGr` zajęć `planned` w przyszłym okresie | Osobny wykres/karta „Prognoza”, nigdy nie dodawana do zarobków |
| **Zadłużenie** | Σ (`amountGr − paidGr`) po nieunieważnionych należnościach | Dashboard, profil ucznia, raport zadłużenia |
| **Przedpłata (saldo ucznia)** | Σ `unallocatedGr` płatności ucznia | Profil ucznia, lista uczniów, dashboard („Przedpłaty: X zł”). To pieniądze otrzymane, ale jeszcze niezarobione |

### 6.2 Kiedy powstaje należność

| Zmiana statusu zajęć | Skutek |
|---|---|
| `planned` → `completed` | Tworzona należność = `priceGr` |
| `planned` → `cancelled`, `billable = false` | Brak należności |
| `planned` → `cancelled`, `billable = true` | Należność = `billableAmountGr` (domyślnie pełna cena, można wpisać np. 50%) |
| `planned` → `no_show` | **Decyzja za każdym razem** (decyzja Kuby): okno oznaczania wymaga wyboru „płatne” (z kwotą, domyślnie pełna cena) albo „niepłatne”; brak wartości domyślnej |
| Status cofnięty (np. `completed` → `planned`) | Należność unieważniana, jeśli nie ma alokacji. Jeśli ma alokacje: alokacje są zwalniane i środki wracają do nadpłaty płatności (użytkownik widzi ostrzeżenie i potwierdza) |
| Zmiana ceny przeprowadzonych zajęć | Aktualizacja `amountGr`. Jeśli nowa kwota < `paidGr`, nadwyżka alokacji wraca do nadpłaty |

Zaplanowane zajęcia **nigdy** nie generują należności.
Oznaczanie „przeprowadzone” jest **ręczne** (decyzja Kuby). Dashboard pokazuje przypomnienie „Masz 3 zajęcia z przeszłości bez statusu” z szybkim oznaczeniem jednym kliknięciem.

### 6.3 Płatność i alokacje

1. Użytkownik wybiera ucznia i kwotę.
2. System proponuje **automatyczną alokację FIFO** (najstarsze nieopłacone należności najpierw); użytkownik może ją ręcznie zmienić (zaznaczyć konkretne zajęcia, wpisać kwoty częściowe).
3. Niezmienniki sprawdzane w domenie i ponownie w API:
   - `Σ allocations ≤ payment.amountGr`
   - dla każdej należności: `paidGr + alokacja ≤ amountGr`
   - alokacje tylko do należności **tego samego ucznia**
   - wszystkie kwoty to dodatnie liczby całkowite (grosze)
4. Zapis jest **atomowy**: dokument płatności + aktualizacje `paidGr` wszystkich dotkniętych należności idą w jednej transakcji (TransactionalBatch w partycji `tenantId`, do 100 operacji) z kontrolą `_etag`. Albo zapisuje się wszystko, albo nic.
5. **Przedpłaty (płatność z góry za kilka zajęć, decyzja Kuby):** płatność może nie mieć żadnych alokacji albo mieć nadwyżkę; ta kwota to saldo przedpłaty ucznia. Gdy powstaje nowa należność (zajęcia oznaczone jako przeprowadzone lub płatne odwołanie), system **automatycznie** pokrywa ją z przedpłaty, w tej samej transakcji, zaczynając od najstarszej płatności (FIFO). Należność jest od razu „opłacona” lub „częściowo opłacona”. Alokację można ręcznie cofnąć lub przenieść. Opcjonalna etykieta płatności, np. „Pakiet 4 × chemia”, służy tylko opisowi; saldo jest w złotówkach i wspólne dla wszystkich przedmiotów ucznia (pytanie otwarte A).
   - Przedpłata wlicza się do **wpływów** w dniu otrzymania, a do **przychodu naliczonego** dopiero, gdy zajęcia się odbędą. Dzięki temu „zarobione” nigdy nie obejmuje zajęć, których jeszcze nie było.
   - Zwrot niewykorzystanej przedpłaty: osobna operacja „zwrot” (ujemny wpływ z datą zwrotu), bez kasowania historii.
6. Storno płatności: unieważnienie dokumentu i zwolnienie alokacji (atomowo). Płatności nie są fizycznie usuwane.

### 6.4 Zaokrąglenia

`priceGr = round_half_up(hourlyRateGr × durationMinutes / 60)`, liczone na liczbach całkowitych. Przykład: 90 zł/h × 45 min = 6750 gr = 67,50 zł. Cena jest liczona raz i zapisywana w zajęciach.

### 6.5 Spójność i kontrola

- Raport „kontrola spójności” (wewnętrzny endpoint diagnostyczny + test): dla każdej należności `paidGr = Σ alokacji wskazujących na nią`. Wykrywa ewentualne rozjechanie danych.
- Raporty miesięczne liczone na żywo z dokumentów (przy tej skali to kilkadziesiąt RU); bez ręcznie utrzymywanych sum, które mogłyby się rozjechać.

---

## 7. Kalendarz i zajęcia cykliczne

### 7.1 Strategia: materializacja z ruchomym horyzontem

Seria przechowuje regułę (`rrule` + godzina lokalna). Konkretne wystąpienia są zapisywane jako dokumenty `lesson` na **12 tygodni do przodu** (konfigurowalne).

Dlaczego tak, a nie „wirtualne” wystąpienia liczone w locie:
- każde wystąpienie może mieć własny status, cenę, notatki i należność;
- konflikty terminów i prognoza działają na zwykłych dokumentach;
- raporty nie muszą rozumieć reguł cyklicznych.

Plan Free SWA obsługuje tylko funkcje HTTP (brak timerów), więc horyzont jest **przedłużany leniwie**: gdy kalendarz, dashboard lub prognoza pytają o zakres poza `generatedUntil`, API dogenerowuje brakujące wystąpienia (idempotentnie po `seriesId + occurrenceDate`) przed odpowiedzią.

### 7.2 Strefa czasowa

Wystąpienia wyliczane są w czasie lokalnym `Europe/Warsaw` (wtorek 17:00) i dopiero potem zamieniane na UTC. Dzięki temu po zmianie czasu (marzec/październik) zajęcia dalej są o 17:00. Testy obejmą tygodnie zmiany czasu.

### 7.3 Edycja serii

Standardowy wybór jak w Google Calendar:
- **Tylko te zajęcia**: wystąpienie dostaje `detachedFromSeries = true`.
- **Te i następne**: seria jest „przecinana” (stara kończy się dzień wcześniej, powstaje nowa); przyszłe, niezmienione ręcznie wystąpienia `planned` są zastępowane.
- **Wszystkie przyszłe**: aktualizacja przyszłych wystąpień `planned`, które nie są odłączone.

Zajęcia przeszłe i te z należnościami nigdy nie są zmieniane automatycznie.

### 7.4 Konflikty terminów

Przy zapisie (i podglądzie w formularzu) API sprawdza nakładanie się przedziałów `[startsAt, endsAt)` z innymi zajęciami `planned`/`completed` w tym samym dniu. Konflikt to **ostrzeżenie z listą kolidujących zajęć**, które użytkownik może świadomie zignorować (np. zajęcia grupowe). Przy tworzeniu serii pokazujemy wszystkie kolizje w horyzoncie.

### 7.5 Subskrybowany kalendarz dla iPhone'a (iCal / .ics)

Nowe wymaganie (13.12.2026): zajęcia mają być widoczne w aplikacji Kalendarz na iPhonie (i w każdym innym kalendarzu: Google, Outlook, macOS) jako **kalendarz subskrybowany**, tylko do odczytu.

**Jak działa**
- W Ustawieniach aplikacji przycisk „Podłącz do kalendarza iPhone”: generuje prywatny adres `webcal://<domena>/api/calendar/<token>.ics` i pokazuje go jako link oraz kod QR. Na iPhonie kliknięcie linku otwiera „Subskrybuj kalendarz”. Ręcznie: Ustawienia → Kalendarz → Konta → Dodaj konto → Inne → Dodaj subskrybowany kalendarz.
- iPhone nie wysyła ciasteczek sesji, dlatego dostęp daje **sekretny token w adresie** (256 bitów, losowy). W bazie trzymamy tylko jego hash (dokument `calendarFeed` w kontenerze `auth`), więc wyciek bazy nie ujawnia działającego adresu.
- **Unieważnienie**: przycisk „Wygeneruj nowy adres” unieważnia stary od razu (np. gdy telefon zginie albo link wycieknie). Wyłączenie konta użytkownika wyłącza też jego kalendarz.
- Endpoint jest jedynym publicznym endpointem z danymi: tylko odczyt, tylko zajęcia, limit zapytań, odpowiedź `404` dla złego tokenu (bez zdradzania, czy istnieje).

**Zawartość kalendarza**
- Zajęcia z okresu od 30 dni wstecz do 120 dni naprzód (wystąpienia serii są materializowane, więc są w pliku; endpoint dogenerowuje horyzont jak każdy inny widok).
- Każde wydarzenie: stały `UID` (id zajęć), czas z `TZID=Europe/Warsaw` (poprawnie po zmianie czasu), tytuł np. „Matematyka: Anna K.”, czas trwania, notatka (opcjonalnie). Odwołane zajęcia mają `STATUS:CANCELLED`, więc znikają lub są przekreślone zamiast wisieć w kalendarzu. Zmiany godziny aktualizują istniejące wydarzenie (ten sam `UID`, nowy `SEQUENCE`/`LAST-MODIFIED`).
- **Prywatność**: domyślnie tylko imię i inicjał nazwiska, bez telefonów, kwot i notatek o uczniach. Opcja w ustawieniach: pełne nazwisko / notatki. Uwaga: jeśli subskrypcja jest dodana przez iCloud, plik pobierają serwery Apple, a nie sam telefon.

**Ograniczenia, które trzeba znać**
- **Częstotliwość odświeżania ustala iPhone**, nie aplikacja. Zwykle od kilkunastu minut do kilku godzin (ustawienie „Pobieranie danych” w iOS). Podajemy podpowiedź `REFRESH-INTERVAL`/`X-PUBLISHED-TTL` (np. 1 h), ale iOS może ją zignorować. Zmiana dodana w panelu nie pojawi się w telefonie natychmiast.
- Kalendarz jest **tylko do odczytu**: zajęć nie edytuje się w iPhonie, tylko w aplikacji.

**Koszt**: każde pobranie to jedno zapytanie w partycji tenanta (kilka–kilkadziesiąt RU). Nawet przy odświeżaniu co 5 minut to pomijalne wobec 1000 RU/s. Odpowiedź ma nagłówki `ETag`/`Last-Modified`, żeby niezmieniony kalendarz nie był przesyłany ponownie. Koszt pozostaje 0 zł.

---

## 8. Przepływ danych

### 8.1 Żądanie API (każde)

```mermaid
sequenceDiagram
    autonumber
    participant B as Przeglądarka
    participant S as Static Web Apps (edge)
    participant F as Funkcja API
    participant I as Cosmos: auth
    participant T as Cosmos: tenantData

    B->>S: GET /api/dashboard?from=..&to=.. (ciasteczko __Host-session)
    S->>F: przekazanie żądania
    F->>F: SHA-256(token z ciasteczka), walidacja parametrów (Zod)
    F->>I: odczyt sesji (point read, ~1 RU)
    alt brak / wygasła sesja lub konto wyłączone
        F-->>B: 401 → ekran logowania
    else sesja ważna
        F->>I: przedłużenie sesji (najwyżej raz na kilka minut)
        F->>T: zapytania w partycji tenantId (parametryzowane)
        T-->>F: dokumenty
        F->>F: obliczenia domenowe (przychód, zadłużenie, prognoza)
        F-->>B: 200 JSON (kwoty w groszach, czasy w UTC)
        B->>B: formatowanie: PLN, DD.MM.YYYY, Europe/Warsaw
    end
```

### 8.2 Oznaczenie zajęć jako przeprowadzone i rejestracja płatności

```mermaid
flowchart TD
    A["Zajęcia: planned"] -->|"Oznacz: przeprowadzone"| B["Lesson.status = completed"]
    B --> C["Charge: amount = priceGr, paidGr = 0 (unpaid)"]
    A -->|"Odwołane, płatne"| C2["Charge: amount = billableAmountGr"]
    A -->|"Odwołane, niepłatne"| X["Brak należności"]
    P["Nowa płatność ucznia"] --> Q["Propozycja alokacji FIFO / wybór ręczny"]
    Q --> R{"Walidacja niezmienników"}
    R -->|błąd| E["400 + opis problemu"]
    R -->|ok| T["TransactionalBatch:<br/>Payment + aktualizacja paidGr należności + Activity"]
    T --> U["Charge.status: paid / partial"]
    T --> V["Nadpłata → kredyt ucznia"]
```

### 8.3 Wdrożenie

```mermaid
flowchart LR
    Dev["Commit / Pull Request"] --> GA["GitHub Actions:<br/>lint + testy + build"]
    GA -->|PR| PREV["Środowisko podglądu SWA<br/>(max 3 w planie Free)"]
    GA -->|merge do main| PROD["Produkcja SWA"]
```

---

## 9. Bezpieczeństwo

| Wymaganie | Rozwiązanie |
|---|---|
| Logowanie | **Własne logowanie: login + hasło**, realizowane w API (`/api/auth/login`, `/logout`, `/me`, `/change-password`). Szczegóły w 9.1. Wbudowane logowanie SWA (`/.auth/*`) jest wyłączone regułami `404`. |
| Kto może wejść | Tylko konta założone przez administratora. **Brak publicznej rejestracji.** Pierwsze konto administratora tworzy jednorazowy skrypt uruchamiany lokalnie (`pnpm create-admin`) bezpośrednio na bazie, więc w API nie istnieje żaden „otwarty” endpoint zakładania kont. |
| Ochrona endpointów | Każdy endpoint poza `/api/auth/login` i kalendarzem `.ics` (chronionym sekretnym tokenem, sekcja 7.5) wymaga ważnej sesji (middleware), a endpointy administracyjne roli `admin`. Frontend jest statyczny i nie zawiera danych, więc może być publiczny; wszystkie dane idą wyłącznie przez chronione API. |
| Sesja | Losowy token 256-bit w ciasteczku `__Host-session` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, bez `Domain`). W bazie tylko hash tokenu. Wygasanie po bezczynności i bezwzględne, wylogowanie unieważnia sesję po stronie serwera. Brak tokenów w `localStorage`. |
| Walidacja | Zod na każdym wejściu API (typy, zakresy, długości tekstu, formaty e-mail/telefonu, kwoty całkowite > 0). Frontend waliduje tylko dla wygody. |
| SQL/NoSQL injection | Wyłącznie zapytania parametryzowane SDK; brak sklejania zapytań z tekstu użytkownika. |
| XSS | React domyślnie escapuje treść; brak `dangerouslySetInnerHTML`; notatki jako zwykły tekst. Nagłówki: `Content-Security-Policy` (bez inline script), `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors 'none'`. Eksport CSV zabezpieczony przed „CSV injection” (prefiks dla `= + - @`). |
| CSRF | API przyjmuje tylko JSON (`Content-Type: application/json`) i weryfikuje nagłówek `Origin` dla metod zmieniających dane. |
| Izolacja danych | `tenantId` z konta użytkownika (sesji), klucz partycji w każdym zapytaniu, testy sprawdzające brak dostępu do cudzego tenanta. |
| Sekrety | Klucz/connection string Cosmos w ustawieniach aplikacji SWA (szyfrowane w spoczynku). Zarządzane funkcje SWA nie obsługują Managed Identity ani Key Vault, więc to jest jedyna droga w planie Free. Klucz można rotować (Cosmos ma dwa klucze). Nie trafia do repozytorium ani do frontendu. |
| Kopie zapasowe | (1) Automatyczny backup Cosmos DB (domyślny okresowy; rozważę tryb ciągły 7-dniowy, który nie jest płatny za przechowywanie, ale **odtworzenie jest płatne ok. 0,15 USD/GB**, przy naszej skali to grosze). (2) **Eksport JSON całych danych** z poziomu aplikacji (przycisk „Pobierz kopię”). (3) Automatyczna cotygodniowa zaszyfrowana kopia (np. GitHub Actions): odłożona na później (decyzja Kuby). |
| Eksport i usunięcie (RODO) | Eksport CSV (zajęcia, płatności, należności, uczniowie) i pełny JSON. Usunięcie ucznia: archiwizacja domyślnie; trwałe usunięcie z danymi (z potwierdzeniem). Usunięcie całego konta/tenanta. Usunięcie ucznia = archiwizacja; trwałe usunięcie danych osobowych = anonimizacja z zachowaniem kwot (sekcja 5.3). |
| Dane demo | Seed oznaczony flagą `demo: true`; przycisk „Usuń dane demonstracyjne” usuwa tylko je. |
| Monitoring | Logi Functions; Application Insights **domyślnie wyłączone** lub z dziennym limitem (sekcja 11), bo to potencjalne źródło kosztów. |

### 9.1 Własne logowanie (login + hasło)

**Czy to działa na SWA Free?** Tak. Plan Free ogranicza tylko *wbudowane* logowanie do Microsoft/GitHub; własne logowanie to zwykłe endpointy HTTP w zarządzanych Functions, które plan Free obsługuje. Nie wymaga planu Standard ani dodatkowych zasobów, więc koszt dalej wynosi 0 zł. Jedno zastrzeżenie dotyczy przekazywania ciasteczek przez platformę (niżej, „Ryzyko platformy”).

**Konta**
- Brak rejestracji. Konta zakłada administrator w panelu „Użytkownicy” (login, nazwa, rola, hasło tymczasowe). Przy pierwszym logowaniu wymuszona zmiana hasła.
- Pierwszy administrator: skrypt `pnpm create-admin` uruchamiany lokalnie z kluczem do bazy. Żaden publiczny endpoint nie tworzy kont.
- Administrator może: zresetować hasło (nowe tymczasowe), wyłączyć konto, wylogować wszystkie sesje użytkownika.
- Użytkownik może: zmienić hasło, zobaczyć aktywne sesje, wylogować inne urządzenia.

**Hasła**
- **Argon2id** (rekomendacja OWASP), parametry minimum OWASP: 19 MiB pamięci, 2 iteracje, równoległość 1, losowa sól. Implementacja w czystym WebAssembly (np. `hash-wasm`), żeby uniknąć problemów z natywnymi modułami przy buildzie zarządzanych Functions. Zapasowo: wbudowany w Node `crypto.scrypt` (bez zależności).
- Zasady wg NIST SP 800-63B: minimum 12 znaków, bez wymuszania „znaków specjalnych”, odrzucanie haseł z listy najpopularniejszych/wyciekłych, maks. 128 znaków.
- Hasła nigdy nie trafiają do logów ani odpowiedzi API.

**Logowanie i ochrona przed zgadywaniem**
- Jednakowy komunikat „Nieprawidłowy login lub hasło” i stały czas odpowiedzi (dla nieistniejącego loginu liczony jest hash „na pusto”), żeby nie zdradzać, które loginy istnieją.
- Limity: po 5 nieudanych próbach na konto rosnące opóźnienie i blokada konta na 15 min; dodatkowy limit prób na adres IP (liczniki w kontenerze `auth` z TTL, bez Redis). Blokada nie unieważnia istniejących sesji, więc atakujący nie „wyloguje” korepetytora.
- Każde logowanie i nieudana próba trafia do dziennika aktywności.

**Sesja**
- Po zalogowaniu: losowy token 32 bajty, w bazie tylko jego SHA-256. Ciasteczko `__Host-session`: `HttpOnly; Secure; SameSite=Strict; Path=/`, bez `Domain`, z rozsądnym `Max-Age` (bardzo długie bywa odrzucane przez platformę).
- Wygasanie (decyzja Kuby): **30 dni bezczynności**, z przesuwaniem przy każdym użyciu, więc regularne korzystanie nie wylogowuje. Dodatkowy limit bezwzględny 90 dni ogranicza skutki ewentualnego przejęcia ciasteczka. Sesje usuwa automatycznie TTL w Cosmos.
- Zmiana hasła i reset przez administratora unieważniają pozostałe sesje. Nowy token po zalogowaniu (ochrona przed „session fixation”).
- Wybieram sesje w bazie zamiast JWT, bo dają natychmiastowe wylogowanie i blokadę konta; koszt to jeden odczyt ~1 RU na żądanie, czyli nic przy limicie 1000 RU/s.

**CSRF**: `SameSite=Strict`, API przyjmuje tylko JSON, sprawdzany jest nagłówek `Origin` dla metod zmieniających dane.

**Ryzyko platformy i plan weryfikacji**: na GitHubie są niezamknięte zgłoszenia, że wdrożone SWA gubi nagłówek `Set-Cookie` z API, gdy ciasteczko ma atrybuty `SameSite` lub `Domain` (lokalnie działa), oraz że SWA nadpisuje nagłówek `Authorization` dla funkcji. Dlatego pierwszym krokiem Etapu 3 będzie krótki test na darmowym zasobie SWA Free (tylko za Twoją zgodą, 0 zł): logowanie, odczyt ciasteczka, wylogowanie, różne warianty atrybutów. Warianty zapasowe, w kolejności:
1. Ciasteczko bez atrybutu `SameSite` (przeglądarki traktują to jako `Lax`) + obowiązkowa kontrola `Origin` i nagłówek `X-Requested-With`, co nadal chroni przed CSRF.
2. Token sesji w niestandardowym nagłówku (np. `X-Session-Token`) trzymany w pamięci karty i `sessionStorage`, chroniony restrykcyjnym CSP. Słabsze wobec XSS, więc tylko jeśli 1. nie zadziała.
3. Jeśli żaden wariant nie działa poprawnie: hosting API poza SWA (sekcja 13), co zgłoszę Ci przed zmianą.

---

## 10. Hosting na Azure: analiza kosztów

### 10.1 Zweryfikowane limity (stan na 12.12.2026)

| Usługa | Darmowy limit | Co po przekroczeniu | Wniosek |
|---|---|---|---|
| **Static Web Apps, Free** | 100 GB transferu/mies., 250 MB na środowisko (500 MB łącznie), 3 środowiska podglądu, 2 domeny własne, 10 aplikacji na subskrypcję, 25 zaproszeń do ról, **brak SLA** | Transfer ponad limit **niedostępny** (nie ma rozliczenia nadwyżki) | Bezpieczne kosztowo. Nasza SPA ma kilka MB; 100 GB to ogromny zapas. |
| **Zarządzane Functions w SWA** | Tylko wyzwalacze HTTP, plan Consumption, limit 45 s na żądanie, brak Managed Identity / Key Vault / Durable | Rozliczane w ramach SWA, brak osobnego zasobu Function App | Wystarczające: API to krótkie zapytania. Brak timerów rozwiązuje leniwe dogenerowanie serii. |
| **Własne Azure Functions** (Consumption: 1 mln wywołań + 400 000 GB-s/mies.; Flex Consumption: 250 000 + 100 000 GB-s) | Nadwyżki płatne; wymaga konta Storage | Niepotrzebne. Podpięcie własnego Function App do SWA wymaga planu **Standard**. Uwaga: Linux Consumption jest wycofywany 30.09.2028. |
| **Cosmos DB Free Tier** | 1000 RU/s + 25 GB, **bezterminowo**, 1 konto na subskrypcję, trzeba włączyć przy tworzeniu konta, niedostępne dla trybu serverless | Przepustowość i magazyn ponad limit płatne wg cennika | Przy **stałej** przepustowości 1000 RU/s na bazie nadwyżka ruchu = spowolnienie (HTTP 429), a nie opłata. Magazyn 25 GB jest dla nas praktycznie nieosiągalny. |
| **Azure SQL Database, darmowa oferta** | 100 000 vCore-sekund + 32 GB danych + 32 GB backupu **na bazę miesięcznie**, do 10 baz na subskrypcję, bezterminowo, automatyczna pauza po 15 min bezczynności (niezmienne), brak SLA | Do wyboru: **pauza do końca miesiąca** albo dalsze działanie za opłatą | Działa, ale z kompromisami (sekcja 10.4). |
| **Azure Storage** | Brak darmowego limitu poza 12-miesięcznym kontem próbnym | Płatne od pierwszego bajtu (grosze) | **Nie używamy.** |
| **Application Insights / Log Analytics** | Ograniczona darmowa ilość ingestu danych | Płatne za GB | Domyślnie wyłączone albo z dziennym limitem. |

### 10.2 Szacunek zużycia dla jednego korepetytora

| Zasób | Szacunek | Limit | Wykorzystanie |
|---|---|---|---|
| Transfer SWA | ~3 MB pierwsze wejście, potem cache; ~200 wejść/mies. → < 1 GB | 100 GB | < 1% |
| Rozmiar aplikacji | ~5–10 MB | 250 MB | ~4% |
| Wywołania API | ~10 000/mies. (+ pobrania kalendarza iPhone, np. ~1500/mies. przy odświeżaniu co pół godziny) | brak twardego limitu w Free | n/d |
| Cosmos RU | odczyt dashboardu ~20–80 RU, zapis płatności z alokacjami ~30–100 RU; szczyt kilkaset RU/s przez ułamek sekundy | 1000 RU/s | szczytowo < 30% |
| Cosmos magazyn | ~5 MB/rok | 25 GB | ~0% |

### 10.3 Azure for Students: na co uważać

Zweryfikowane w FAQ Azure Education Hub:
- 100 USD kredytu na 12 miesięcy, bez karty płatniczej. Opłaty są pobierane z kredytu.
- Po wyczerpaniu kredytu lub po 12 miesiącach (co pierwsze), jeśli nie przejdziesz na Pay-As-You-Go ani nie odnowisz oferty, **subskrypcja jest anulowana, a wdrożone zasoby wyłączane**. Jest 90 dni na przejście na Pay-As-You-Go.
- Odnowienie jest możliwe co roku, dopóki masz status studenta.

Wnioski:
1. **Kredyt to bufor bezpieczeństwa, nie hosting.** Architektura jest zaprojektowana tak, żeby zużycie kredytu wynosiło 0 USD. Jeśli coś zacznie go zużywać, to jest błąd do naprawy, a nie „normalny koszt”.
2. Brak karty w subskrypcji studenckiej oznacza, że nie da się „przypadkiem” zapłacić więcej niż kredyt. To dobre na start.
3. **Ryzyko ciągłości:** aplikacja do codziennej pracy nie może zniknąć, bo wygasł status studenta. Kuba ma uprawnienia studenckie jeszcze ok. 2 lata (do ok. końca 2028), a ofertę trzeba odnawiać co 12 miesięcy. Plan: przed końcem uprawnień przenieść zasoby do zwykłej subskrypcji Pay-As-You-Go (te same darmowe plany SWA Free i Cosmos Free Tier tam działają, ale subskrypcja ma kartę, więc zabezpieczenia z sekcji 11 stają się kluczowe) albo przejść na alternatywę z sekcji 13. Eksport JSON pozwala przenieść dane w każdej chwili.
4. Darmowe granty Functions dotyczą subskrypcji płatnych (Pay-As-You-Go). Dla nas nieistotne, bo nie używamy osobnego Function App.

### 10.4 Wybór bazy: Cosmos DB (rekomendacja) czy Azure SQL (wariant B)

| Kryterium | Cosmos DB Free Tier | Azure SQL, darmowa oferta |
|---|---|---|
| Koszt stały | 0 zł | 0 zł |
| Ryzyko kosztu przy nadmiernym ruchu | **Brak**: stała przepustowość, nadwyżka = HTTP 429 | Brak tylko przy opcji „pauza do końca miesiąca”, która oznacza **niedostępność aplikacji** do 1. dnia następnego miesiąca |
| Dostępność | Zawsze włączona, opóźnienie rzędu ms | Usypia się po 15 min bezczynności; wybudzenie trwa zwykle kilkadziesiąt sekund, przy limicie 45 s na żądanie API trzeba ekranu „wybudzam bazę” i ponowień |
| Budżet czasu pracy | Nie dotyczy | 100 000 vCore-s. Przy minimum 0,5 vCore to ~55 h „obudzonej” bazy miesięcznie. Każda wizyta to faktycznie czas wizyty + 15 min do pauzy. Przy 3 wizytach dziennie po ~5 min: ~3 × 20 min × 30 dni = 30 h. Mieści się, ale z umiarkowanym zapasem, a każdy błąd (np. zewnętrzny monitoring „pingujący” API) może go wyczerpać |
| Relacje i transakcje | Brak kluczy obcych; transakcje atomowe w obrębie partycji (wystarcza, bo cały tenant to jedna partycja). Spójność pilnowana w domenie + testy + raport kontroli spójności | **Pełne ACID, klucze obce, ograniczenia CHECK**: baza sama pilnuje spójności finansowej |
| Raporty | Agregacje w kodzie (przy tej skali trywialne) | SQL `GROUP BY`, widoki |
| Multi-tenant w przyszłości | Naturalnie: tenant = partycja; 1000 RU/s wystarczy dla wielu korepetytorów | Budżet vCore-s jest na bazę; przy wielu użytkownikach baza szybciej wyczerpie limit |
| SLA | Tak | Brak SLA w darmowej ofercie |

**Rekomendacja: Cosmos DB.** Najważniejsze dla Ciebie są: 0 zł, brak ryzyka kosztów i aplikacja do codziennej pracy. Cosmos spełnia te trzy warunki bez kompromisów. Azure SQL daje lepsze gwarancje relacyjne, ale w darmowej wersji kosztem usypiania bazy i miesięcznego budżetu, którego wyczerpanie wyłącza aplikację. Brak relacyjnych ograniczeń w Cosmos kompensuję: wydzieloną warstwą domenową, transakcjami atomowymi w partycji, kontrolą `_etag`, testami niezmienników i raportem spójności.

Jeśli wolisz relacyjną bazę mimo usypiania, wariant B jest w pełni wykonalny i zmienia tylko warstwę repozytoriów (Drizzle ORM + Azure SQL).

---

## 11. Zabezpieczenia przed kosztami

1. **Tylko zasoby z darmowym limitem**: SWA Free, Cosmos DB z włączonym Free Tier. Żadnych kont Storage, Function App, App Service, Container Apps, Key Vault.
2. **Cosmos DB**: przepustowość **stała 1000 RU/s na poziomie bazy** (nie autoscale, nie przepustowość per kontener). Bez replikacji geograficznej i bez stref dostępności (płatne dodatki). Sprawdzenie w portalu, że baner „Free Tier” jest aktywny, zanim utworzymy bazę.
3. **Infrastruktura jako kod** (Bicep) z jawnie wpisanymi SKU (`Free`, `enableFreeTier: true`, stała przepustowość), żeby nic nie dało się utworzyć „domyślnie płatnie”. Przegląd szablonu przez Ciebie przed pierwszym wdrożeniem.
4. **Budżet i alerty w Cost Management**: budżet np. 1 USD/mies. z alertem e-mail przy 1%, 50% i 100% oraz alert prognozowanych kosztów. Uwaga: budżet w Azure **tylko powiadamia**, nie blokuje usług.
5. **Azure Policy „Allowed resource types”** na grupie zasobów: dozwolone tylko `Microsoft.Web/staticSites` i `Microsoft.DocumentDB/databaseAccounts`. Blokuje przypadkowe utworzenie czegokolwiek innego.
6. **Application Insights**: wyłączone; jeśli włączone, to z dziennym limitem ingestu (np. 0,1 GB) i krótką retencją.
7. **Ochrona przed nadużyciem API**: wszystkie endpointy poza logowaniem wymagają sesji; logowanie ma limity prób i opóźnienia; limity rozmiaru żądań; paginacja; nadmiar ruchu i tak kończy się na 429 z Cosmos zamiast kosztów.
8. **Comiesięczny przegląd**: w README checklista „sprawdź Cost Management i limity”, a w aplikacji (zakładka Ustawienia) informacja o zużytym miejscu w bazie.
9. **Subskrypcja Azure for Students na start** (bez karty), z planem przejścia opisanym w 10.3.

---

## 12. Ryzyka i ograniczenia

| Ryzyko | Prawdopodobieństwo | Wpływ | Mitygacja |
|---|---|---|---|
| Wygaśnięcie Azure for Students → wyłączenie zasobów | Pewne za ok. 2 lata; co roku trzeba odnowić ofertę | Wysoki | Przypomnienie w kalendarzu, eksport danych, przeniesienie do PAYG lub alternatywy (sekcja 13) |
| Zmiana warunków darmowych planów przez Microsoft | Niskie/średnie | Wysoki | Monitoring ogłoszeń, eksport danych, warstwa repozytoriów pozwalająca zmienić bazę |
| Brak SLA w SWA Free | Niskie | Średni | Akceptowalne dla jednego użytkownika; plan Standard ~9 USD/mies. tylko za Twoją zgodą |
| Zimny start funkcji (kilka sekund po dłuższej przerwie) | Wysokie | Niski | Szkielety ładowania (skeleton UI), cache TanStack Query, lekki bundle API |
| Własne logowanie to więcej odpowiedzialności (hasła, sesje, zgadywanie haseł) | Średnie | Wysoki | Sprawdzone biblioteki (Argon2id), brak publicznej rejestracji, limity prób, testy bezpieczeństwa logowania, 2FA świadomie pominięte (decyzja Kuby), do dodania w przyszłości bez zmian w modelu |
| **Platforma SWA a ciasteczka z API**: na GitHubie są zgłoszenia (Azure/static-web-apps #760), że wdrożone SWA gubi `Set-Cookie` z atrybutem `SameSite` lub `Domain`; SWA potrafi też nadpisywać nagłówek `Authorization` | Średnie | Wysoki | **Test na początku Etapu 3** (sekcja 9.1): jeśli ciasteczko z `SameSite` nie przejdzie, wariant zapasowy opisany w 9.1. Nie używamy nagłówka `Authorization`. |
| Błąd w logice finansowej | Średnie | Wysoki | Logika w czystej domenie, testy jednostkowe niezmienników, testy właściwości (property-based) alokacji, raport spójności, brak fizycznego usuwania płatności |
| Brak relacyjnych ograniczeń w Cosmos | Średnie | Średni | Jak wyżej; transakcje w partycji; `_etag` |
| Utrata danych przez błąd użytkownika | Średnie | Wysoki | Unieważnianie zamiast usuwania, dziennik aktywności, backup Cosmos, eksport JSON, opcjonalna kopia tygodniowa |
| Konflikty przy edycji z dwóch urządzeń | Niskie | Niski | Współbieżność optymistyczna (`_etag`) i komunikat „dane zmieniły się, odśwież” |
| Klucz Cosmos w ustawieniach aplikacji (brak Managed Identity w Free) | Niskie | Wysoki | Klucz tylko w ustawieniach SWA, nigdy w repo, możliwość rotacji, dostęp do portalu Azure chroniony MFA |
| Limit 45 s na żądanie API | Niskie | Niski | Operacje są krótkie; duże eksporty stronicowane |

---

## 13. Alternatywa poza Azure

Jeśli Azure przestanie być darmowy (np. koniec Azure for Students bez chęci podpinania karty), proponuję:

- **Frontend + API**: Cloudflare Pages + Pages Functions (lub Vercel Hobby). Kod React SPA bez zmian; handlery API przeniesione do innego środowiska uruchomieniowego (logika domenowa bez zmian, bo jest niezależna od platformy).
- **Baza**: **Neon (PostgreSQL) Free**: 1 GB na projekt, 100 CU-godzin/mies. na projekt, usypianie po 5 min bezczynności, a po przekroczeniu limitu **zawieszenie zamiast opłat** (dane nie są usuwane). Relacyjna baza z ACID, więc to także dobry kierunek, jeśli bardziej cenisz relacje niż „zawsze włączoną” bazę.
- **Logowanie**: Auth.js lub Cloudflare Access (do weryfikacji w razie potrzeby).

Limity Cloudflare i Vercel zweryfikuję dokładnie dopiero, jeśli wybierzesz tę ścieżkę. Dzięki eksportowi JSON i warstwie repozytoriów migracja jest projektem na dni, nie tygodnie.

---

## 14. Plan kolejnych etapów

| Etap | Zakres | Rezultat |
|---|---|---|
| 2. UX/UI | Mapa aplikacji, nawigacja (sidebar), makiety dashboardu, ucznia, kalendarza, finansów, raportów; system kolorów i typografii, jasny/ciemny motyw, zachowanie na telefonie | Dokument + klikalny prototyp do akceptacji |
| 3. Implementacja | Na start test logowania na darmowym SWA (sekcja 9.1), potem moduł po module: fundament (monorepo, logowanie i konta, tenant) → uczniowie → kalendarz i serie → należności i płatności → dashboard → raporty i CSV → eksport/usuwanie/demo | Pull requesty per moduł, każdy z testami |
| 4. Testy | Finanse, alokacje, płatności częściowe, cykliczność i zmiana czasu, walidacja, autoryzacja, responsywność (Playwright) | Raport z testów |
| 5. Wdrożenie | Bicep, GitHub Actions, polityki kosztowe, README (lokalnie + Azure), weryfikacja limitów | Działająca aplikacja na Azure za 0 zł |

---

## 15. Decyzje, pytania otwarte i prośba o akceptację

**Decyzje Kuby (13.12.2026):**

| # | Temat | Decyzja | Gdzie w dokumencie |
|---|---|---|---|
| 1 | Baza danych | Cosmos DB Free Tier | 10.4 |
| 2 | Logowanie | Login + hasło, konta zakłada Kuba, bez 2FA, sesja 30 dni bezczynności; test ciasteczek na SWA na początku Etapu 3 | 9.1 |
| 3 | Frontend | React + Vite (SPA) zaakceptowany | 3.1 |
| 4 | Użytkownik | Korepetytorem jest kolega Kuby; Kuba jest administratorem i właścicielem subskrypcji Azure | 4.3, 9.1 |
| 5 | Zajęcia niezrealizowane | Decyzja o płatności za każdym razem | 6.2 |
| 6 | Oznaczanie zajęć | Ręcznie, z przypomnieniem na dashboardzie | 6.2 |
| 7 | Przedpłaty | Uczniowie płacą z góry za kilka zajęć; automatyczne rozliczanie z przedpłaty | 6.3 |
| 8 | Usuwanie ucznia | Historia ma zostać: archiwizacja, a dla RODO anonimizacja z zachowaniem kwot | 5.3, 9 |
| 9 | Automatyczna kopia zapasowa | Do rozważenia później; na start backup Cosmos + ręczny eksport JSON | 9 |
| 10 | Stawki | Różne stawki per przedmiot (np. biologia 180 zł/h, chemia 220 zł/h) | 5.3 |
| 11 | Cena zajęć | Zawsze ze stawki godzinowej (ręczna korekta pojedynczych zajęć zostaje jako wyjątek z wymagań) | 5.3, 6.4 |
| 12 | Zajęcia grupowe | Nie teraz; model pozostaje „jedne zajęcia = jeden uczeń” | 5 |
| 13 | Azure for Students | Jeszcze ok. 2 lata; plan przejścia przed końcem 2028 | 10.3 |
| – | Kalendarz iPhone | Subskrybowany kalendarz .ics | 7.5 |

**Pytania otwarte (mają domyślne odpowiedzi, więc nie blokują Etapu 2):**

- **A. Przedpłata a przedmiot:** czy przedpłata ucznia może pokrywać zajęcia z dowolnego przedmiotu (domyślnie tak, jedno saldo w złotówkach), czy np. „pakiet chemii” ma pokrywać tylko chemię?
- **B. Dostęp administratora do danych:** czy Ty jako administrator masz widzieć dane uczniów i finanse kolegi? Domyślnie proponuję, że **nie**: administrator zarządza tylko kontami (zakładanie, reset hasła, blokada), a dane widzi tylko korepetytor. To lepsze dla prywatności danych uczniów.

**Prośba o akceptację:** proszę o akceptację tej architektury przed rozpoczęciem Etapu 2 (UX/UI). Do tego czasu nie piszę kodu aplikacji i nie tworzę żadnych zasobów w Azure.

---

## 16. Źródła

Limity zweryfikowane 12.12.2026:

- Azure Static Web Apps: [limity (quotas)](https://learn.microsoft.com/azure/static-web-apps/quotas), [plany Free/Standard](https://learn.microsoft.com/azure/static-web-apps/plans), [API: przegląd](https://learn.microsoft.com/azure/static-web-apps/apis-overview), [zarządzane funkcje](https://learn.microsoft.com/azure/static-web-apps/apis-functions), [obsługiwane środowiska uruchomieniowe](https://learn.microsoft.com/azure/static-web-apps/languages-runtimes), [uwierzytelnianie](https://learn.microsoft.com/azure/static-web-apps/authentication-authorization), [ograniczanie dostawcy Entra ID (Q&A)](https://learn.microsoft.com/en-us/answers/questions/1418104/how-can-you-limit-which-tenant-authentication-is-a), [wycofanie „database connections”](https://mc.merill.net/message/AZ500848)
- Kalendarz iCalendar: [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545), [RFC 7986 (REFRESH-INTERVAL)](https://www.rfc-editor.org/rfc/rfc7986)
- Własne logowanie: [zgłoszenie: SWA gubi ciasteczka z `SameSite`/`Domain` (Azure/static-web-apps #760)](https://github.com/Azure/static-web-apps/issues/760), [zarządzane Functions SWA: wbudowane Easy Auth nie do wyłączenia (Q&A)](https://learn.microsoft.com/en-us/answers/questions/5658836/static-web-app-with-managed-function-cant-turn-off), [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- Azure Functions: [cennik i darmowe granty](https://azure.microsoft.com/pricing/details/functions/), [Flex Consumption](https://learn.microsoft.com/azure/azure-functions/flex-consumption-plan), [plan Consumption i wycofanie Linux Consumption](https://learn.microsoft.com/azure/azure-functions/consumption-plan)
- Azure Cosmos DB: [Free Tier](https://learn.microsoft.com/azure/cosmos-db/free-tier), [backup ciągły](https://learn.microsoft.com/azure/cosmos-db/continuous-backup-restore-introduction)
- Azure SQL Database: [darmowa oferta](https://learn.microsoft.com/azure/azure-sql/database/free-offer)
- Azure for Students: [FAQ Azure Education Hub](https://learn.microsoft.com/azure/education-hub/faq)
- Neon: [plan Free](https://neon.com/docs/introduction/free-plan)
