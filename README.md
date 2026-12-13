# Panel korepetytora

Aplikacja webowa dla korepetytora: uczniowie, kalendarz zajęć, należności, płatności i przychody.
Działa w przeglądarce (komputer i telefon), hostowana za darmo na Azure.

Dokumentacja projektu:

- [Etap 1: analiza i architektura](docs/ETAP1-architektura.md)
- [Etap 2: projekt UX/UI](docs/ETAP2-ux-ui.md)

## Stan prac (Etap 3)

| Moduł                                              | Stan   |
| -------------------------------------------------- | ------ |
| Fundament (monorepo, CI, domena: pieniądze i czas) | gotowy |
| Logowanie, sesje, konta (administrator)            | gotowy |
| Uczniowie, przedmioty i stawki                     | gotowy |
| Kalendarz i zajęcia cykliczne                      | gotowy |
| Należności, płatności, przedpłaty i zwroty         | gotowy |
| Pulpit                                             | gotowy |
| Raporty i eksport CSV                              | gotowy |
| Kalendarz dla iPhone'a (subskrypcja .ics)          | gotowy |
| Eksport danych, dane demonstracyjne, usuwanie      | gotowy |

## Struktura

```
apps/web          React + Vite + TypeScript + Tailwind (interfejs)
apps/api          Azure Functions v4 (Node 22, TypeScript): API pod /api
packages/domain   czysta logika domenowa (kwoty w groszach, czas Europe/Warsaw)
packages/contracts schematy Zod wspólne dla API i interfejsu
docs/             dokumentacja etapów
```

## Uruchomienie lokalne

Wymagania: Node.js 22, pnpm 10 (`corepack enable`), Docker (emulator Cosmos DB).

```bash
pnpm install

# 1. Emulator Cosmos DB
docker run -d --name cosmos -p 8081:8081 \
  mcr.microsoft.com/cosmosdb/linux/azure-cosmos-emulator:vnext-preview --protocol http

# 2. Konfiguracja API (domyślne wartości pasują do emulatora)
cp apps/api/local.settings.example.json apps/api/local.settings.json

# 3. Baza i pierwsze konto administratora (hasło tymczasowe zostaniesz poproszony wpisać)
pnpm --filter @panel/api db:init
pnpm --filter @panel/api create-admin -- --login kuba --name "Kuba"

# 4. API (port 7071) i interfejs (port 5173), w dwóch terminalach
pnpm --filter @panel/api dev
pnpm --filter @panel/web dev
```

Otwórz http://localhost:5173, zaloguj się i ustaw własne hasło. Korepetytora dodajesz w zakładce
„Użytkownicy” (albo `pnpm --filter @panel/api create-user -- --login marek --name "Marek" --role owner`).

`pnpm --filter @panel/api dev` uruchamia lekki serwer deweloperski z tym samym kodem tras co produkcja.
Alternatywnie można użyć Azure Functions Core Tools (`pnpm --filter @panel/api build && cd apps/api && func start`).

## Testy i jakość

```bash
pnpm lint && pnpm format:check
pnpm typecheck
pnpm test                                        # jednostkowe
COSMOS_TEST_ENDPOINT=http://localhost:8081 pnpm test   # + integracyjne z emulatorem
pnpm build
pnpm e2e                                         # end-to-end: przeglądarka + API + emulator
```

Testy end-to-end (`e2e/`, Playwright) same uruchamiają API (port 7072) i aplikację (5174) na osobnej bazie `e2e`, zakładają konta skryptem `create-user` i przechodzą główne scenariusze: konta i logowanie, od ucznia do płatności i kalendarza na iPhone'a, dane demo i usuwanie, widok na telefonie. Przed pierwszym uruchomieniem: `pnpm --filter @panel/e2e exec playwright install chromium`.

CI (GitHub Actions) uruchamia to wszystko przy każdym pull requeście, razem z emulatorem Cosmos DB. Gdy testy end-to-end nie przejdą, raport z nich jest do pobrania jako artefakt `playwright-report`.

## Bezpieczeństwo (skrót)

- Logowanie loginem i hasłem; konta zakłada administrator, brak publicznej rejestracji.
- Hasła: Argon2id. Sesja: losowy token w ciasteczku `__Host-session` (HttpOnly, Secure, SameSite=Strict), w bazie tylko jego hash; wygasa po 30 dniach bez korzystania (maks. 90 dni).
- Blokada konta po 5 nieudanych próbach (15 min), limit prób z jednego adresu IP.
- Kalendarz dla iPhone'a: jedyny publiczny adres z danymi (`/api/calendar/<token>.ics`), tylko do odczytu. Token to 32 losowe bajty, w bazie tylko jego hash; nowy adres lub wyłączenie unieważnia stary od razu, wyłączone konto nie udostępnia kalendarza. Domyślnie imię i inicjał nazwiska, bez notatek. Limit błędnych prób z jednego adresu IP.
- Dane (Ustawienia): pełna kopia JSON i pliki CSV; dane demo tylko do pustego konta (flaga `demo: true`, usuwane razem ze wszystkim, co należy do uczniów demo); usunięcie wszystkich danych wymaga wpisania słowa USUŃ i hasła. Administrator może trwale usunąć wyłączone konto razem z danymi (RODO), ale nie ma do tych danych wglądu.
- Ochrona CSRF (sprawdzanie `Origin`, tylko JSON), nagłówki bezpieczeństwa i CSP w `apps/web/public/staticwebapp.config.json`.

## Wdrożenie na Azure

Instrukcja krok po kroku: [docs/ETAP5-wdrozenie.md](docs/ETAP5-wdrozenie.md). Infrastruktura jest opisana
w `infra/main.bicep` (Static Web Apps Free, Cosmos DB Free Tier z limitem 1000 RU/s na konto, budżet
z alertami, Azure Policy dopuszczająca tylko te zasoby). Wdrożenie robi `.github/workflows/deploy.yml`
po każdym udanym CI na `main`; po wdrożeniu `pnpm --filter @panel/api smoke <adres>` sprawdza aplikację.
Nie twórz żadnych zasobów Azure poza opisanymi w dokumentacji: wszystkie mają darmowe limity.
