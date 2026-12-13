# Etap 5: wdrożenie na Azure

Instrukcja krok po kroku: od pustej subskrypcji Azure for Students do działającej aplikacji.
Wszystkie zasoby są w darmowych planach, a koszt ma wynosić **0 zł miesięcznie**.

Co jest w repozytorium:

| Plik | Do czego służy |
|---|---|
| `infra/main.bicep` | Cała infrastruktura jako kod: SWA Free, Cosmos DB Free Tier z bazą i kontenerami, budżet, blokada innych typów zasobów |
| `.github/workflows/deploy.yml` | Wdrożenie po każdym udanym CI na `main` (albo ręcznie) |
| `apps/api/scripts/create-user.ts` | Założenie pierwszego konta administratora prosto w bazie |
| `apps/api/scripts/smoke.ts` | Sprawdzenie wdrożonej aplikacji: nagłówki, ciasteczko sesji, IP klienta |

## Co powstanie i ile to kosztuje

| Zasób | Plan | Darmowy limit | Zabezpieczenie |
|---|---|---|---|
| Static Web Apps (strona + API) | **Free** | 100 GB transferu, 250 MB aplikacji | Plan Free nie ma rozliczenia nadwyżek: po limicie usługa przestaje odpowiadać, nie nalicza opłat |
| Cosmos DB | **Free Tier** | 1000 RU/s i 25 GB | Limit przepustowości całego konta ustawiony na 1000 RU/s, więc nie da się przydzielić płatnej przepustowości. Stała przepustowość bez autoscale, bez replik i stref dostępności |
| Budżet | Cost Management | bezpłatny | Alert e-mail przy pierwszym groszu kosztów, przy 1 USD i przy prognozie 1 USD |
| Azure Policy | „Allowed resource types” | bezpłatna | W grupie zasobów nie da się utworzyć niczego poza SWA i Cosmos DB |

Nie powstają: Application Insights, konto Storage, Function App, Key Vault.

Zmiana względem planu z Etapu 1: **bez środowisk podglądu dla PR**. W planie Free podgląd
korzystałby z tej samej, produkcyjnej bazy, więc niesprawdzony kod z PR mógłby zmienić
prawdziwe dane korepetytora. Każdy PR i tak przechodzi pełne CI z testami e2e.

## Krok 0. Zanim zaczniesz

- Subskrypcja Azure for Students jest aktywna (portal → Subskrypcje).
- W tej subskrypcji nie ma innego konta Cosmos DB z Free Tier (jedno na subskrypcję).
  Jeśli jest, wdrożenie zatrzyma się z błędem i nic nie zostanie naliczone.
- Na portalu masz włączone MFA (dostęp do portalu = dostęp do danych).

## Krok 1. Cloud Shell bez konta Storage

Cloud Shell z kontem Storage byłby płatny, dlatego używamy sesji tymczasowej:

1. Portal → Subskrypcje → Twoja subskrypcja → Dostawcy zasobów → wyszukaj `Microsoft.CloudShell`
   → **Zarejestruj** (jednorazowo).
2. Uruchom Cloud Shell (ikona `>_` na górnym pasku), wybierz **Bash**.
3. W oknie „Getting started” wybierz **No storage account required**, wybierz subskrypcję,
   **Apply**.

Pliki w tej sesji znikają po jej zamknięciu, ale nie są tu potrzebne.

## Krok 2. Utworzenie zasobów

W Cloud Shell:

```bash
git clone https://github.com/JakubMadro/PanelKorepetytora.git
cd PanelKorepetytora

az group create --name rg-panel-korepetytora --location westeurope

# podgląd: co dokładnie powstanie (nic jeszcze nie tworzy)
az deployment group what-if --resource-group rg-panel-korepetytora \
  --template-file infra/main.bicep --parameters budgetEmail=TWOJ_EMAIL

# utworzenie
az deployment group create --resource-group rg-panel-korepetytora \
  --template-file infra/main.bicep --parameters budgetEmail=TWOJ_EMAIL
```

Na końcu w `outputs` jest `appUrl`: adres aplikacji (`https://….azurestaticapps.net`).

Możliwe błędy:
- **Nazwa konta Cosmos zajęta**: dodaj `namePrefix=panelkuba` (inny prefiks, małe litery).
- **„The selected region is currently not accepting new customers”**: Azure wstrzymał region dla
  nowych klientów. Szablon ma dwa parametry: `location` (baza Cosmos DB) i `swaLocation` (aplikacja;
  SWA działa tylko w westeurope, eastus2, centralus, westus2, eastasia). Dozwolone regiony subskrypcji
  pokazuje `az policy assignment list -o json --query "[].{nazwa:displayName, parametry:parameters}"`.
- **Budżet nieobsługiwany przez typ subskrypcji**: powtórz z `createBudget=false` i ustaw budżet
  w portalu (Cost Management → Budżety).

Sprawdź w portalu:
- Cosmos DB → Przegląd: **Free Tier Discount: Opted In**; Ustawienia → Limit przepustowości: 1000 RU/s.
- Static Web App → Przegląd: plan **Free**.
- Cost Management → Budżety: budżet 1 USD.

## Krok 3. Token wdrożeniowy do GitHuba

1. Portal → Static Web App → Przegląd → **Manage deployment token** → skopiuj.
2. GitHub → repozytorium → Settings → Secrets and variables → Actions → **New repository secret**:
   nazwa `AZURE_STATIC_WEB_APPS_API_TOKEN`, wartość: skopiowany token.

Token pozwala tylko wgrywać nową wersję tej jednej aplikacji. Gdyby wyciekł, w tym samym miejscu
portalu można go zresetować.

## Krok 4. Pierwsze wdrożenie

GitHub → Actions → **Wdrożenie** → Run workflow (gałąź `main`). Kolejne wdrożenia uruchamiają
się same po każdym scaleniu PR, gdy CI przejdzie.

## Krok 5. Konto administratora

Na swoim komputerze (Node 22, pnpm, sklonowane repozytorium po `pnpm install`). Klucz bazy:
portal → Cosmos DB → Klucze → **PRIMARY KEY**. Nie zapisuj go w żadnym pliku:

```bash
COSMOS_ENDPOINT="https://panelkorepetytora-db.documents.azure.com:443/" \
COSMOS_KEY="WKLEJ_KLUCZ" \
COSMOS_DATABASE=panel \
pnpm --filter @panel/api create-admin -- --login kuba --name "Kuba"
```

Skrypt zapyta o hasło tymczasowe (min. 12 znaków). Zmienisz je przy pierwszym logowaniu.

## Krok 6. Sprawdzenie wdrożenia

```bash
SMOKE_LOGIN=kuba SMOKE_PASSWORD='hasło tymczasowe' \
pnpm --filter @panel/api smoke https://ADRES.azurestaticapps.net
```

Skrypt sprawdza nagłówki bezpieczeństwa, routing podstron, wyłączenie wbudowanego logowania SWA,
źródło adresu IP klienta i **czy SWA przepuszcza ciasteczko sesji** (znane zgłoszenie
Azure/static-web-apps #760). Na koniec wylogowuje się, więc nic nie zostaje.

Jeśli punkt „platforma przepuszcza ciasteczko sesji” albo „adres klienta z nagłówka platformy”
nie przejdzie, wklej mi wynik. Niczego wtedy nie przestawiaj samodzielnie: warianty zapasowe są
opisane w docs/ETAP1-architektura.md (9.1) i wybierzemy je razem.

## Krok 7. Uruchomienie dla korepetytora

1. Zaloguj się w przeglądarce, zmień hasło tymczasowe.
2. Użytkownicy → Dodaj konto: login korepetytora, rola **Korepetytor**, hasło tymczasowe.
   Przekaż mu adres i hasło osobnym kanałem.
3. Korepetytor po zalogowaniu może wczytać dane demo (Ustawienia → Dane), obejrzeć aplikację
   i usunąć je przed wpisaniem prawdziwych uczniów.
4. Kalendarz iPhone: Ustawienia → Kalendarz iPhone → Generuj adres (działa od razu, bo strona ma HTTPS).

## Krok 8. Kontrola kosztów (po 2–3 dniach, potem raz w miesiącu)

- Cost Management → Analiza kosztów dla grupy `rg-panel-korepetytora`: **0,00**.
- Cosmos DB → Metryki → **Normalized RU Consumption**: daleko od 100%. Dla porównania
  szacunki z docs/ETAP4-testy.md.
- Static Web App → Przegląd → Użycie przepustowości: daleko od 100 GB.
- Raz w roku: odnowienie Azure for Students (Education Hub). Przed końcem statusu studenta
  trzeba przenieść zasoby (docs/ETAP1-architektura.md, 10.3).

## Usunięcie wszystkiego

```bash
az group delete --name rg-panel-korepetytora
```

Usuwa aplikację i bazę razem z danymi, więc najpierw pobierz kopię (Ustawienia → Dane → Pełna kopia).
