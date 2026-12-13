// Panel Korepetytora: cała infrastruktura w jednej grupie zasobów, wyłącznie w darmowych planach
// (docs/ETAP1-architektura.md, sekcja 11; instrukcja: docs/ETAP5-wdrozenie.md).
//
//   az deployment group create -g <grupa> -f infra/main.bicep -p budgetEmail=<e-mail>
//
// Co powstaje i dlaczego nic nie kosztuje:
// - Static Web Apps w planie Free (SKU zapisane na sztywno),
// - Cosmos DB z Free Tier i limitem całego konta 1000 RU/s (więcej nie da się przydzielić),
//   jedna baza ze stałą przepustowością 1000 RU/s współdzieloną przez kontenery,
// - budżet 1 USD/mies. z alertami e-mail (tylko powiadamia),
// - zasada Azure Policy: w tej grupie można tworzyć tylko powyższe typy zasobów.

@description('Region bazy Cosmos DB (tu leżą dane). Decyzja 13.12: UE.')
param location string = 'northeurope'

@description('Region Static Web Apps (strona jest globalna, tu działa API). SWA ma tylko te regiony; westeurope wstrzymany dla nowych klientów (12.2026).')
@allowed(['westeurope', 'eastus2', 'centralus', 'westus2', 'eastasia'])
param swaLocation string = 'eastus2'

@description('Prefiks nazw (małe litery i cyfry). Nazwa konta Cosmos musi być unikalna w całym Azure.')
@minLength(3)
@maxLength(20)
param namePrefix string = 'panelkorepetytora'

@description('Adres e-mail do alertów budżetu.')
param budgetEmail string

@description('false pomija budżet (gdyby typ subskrypcji go nie obsługiwał); wtedy ustaw go w portalu.')
param createBudget bool = true

@description('Pierwszy dzień bieżącego miesiąca, np. 2026-12-01 (wymóg budżetu Azure).')
param budgetStartDate string = '${utcNow('yyyy-MM')}-01'

var cosmosName = '${namePrefix}-db'
var databaseName = 'panel'

// --- Cosmos DB: Free Tier + twardy limit przepustowości konta ---
resource cosmos 'Microsoft.DocumentDB/databaseAccounts@2024-11-15' = {
  name: cosmosName
  location: location
  kind: 'GlobalDocumentDB'
  properties: {
    databaseAccountOfferType: 'Standard'
    enableFreeTier: true
    capacity: {
      totalThroughputLimit: 1000
    }
    locations: [
      {
        locationName: location
        failoverPriority: 0
        isZoneRedundant: false // strefy dostępności są płatne
      }
    ]
    enableMultipleWriteLocations: false
    enableAutomaticFailover: false
    consistencyPolicy: {
      defaultConsistencyLevel: 'Session'
    }
    minimalTlsVersion: 'Tls12'
    // zarządzane funkcje SWA nie mają stałego adresu IP ani Managed Identity,
    // więc dostęp przez internet z kluczem (klucz tylko w ustawieniach SWA)
    publicNetworkAccess: 'Enabled'
    disableLocalAuth: false
  }
}

resource database 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases@2024-11-15' = {
  parent: cosmos
  name: databaseName
  properties: {
    resource: {
      id: databaseName
    }
    // stała przepustowość na bazie (bez autoscale), współdzielona przez kontenery
    options: {
      throughput: 1000
    }
  }
}

// te same kontenery co apps/api/src/data/cosmos.ts (CONTAINERS)
resource authContainer 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2024-11-15' = {
  parent: database
  name: 'auth'
  properties: {
    resource: {
      id: 'auth'
      partitionKey: {
        paths: ['/pk']
        kind: 'Hash'
      }
      defaultTtl: -1 // sesje i liczniki prób wygasają same (TTL ustawiany per dokument)
    }
  }
}

resource tenantDataContainer 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2024-11-15' = {
  parent: database
  name: 'tenantData'
  properties: {
    resource: {
      id: 'tenantData'
      partitionKey: {
        paths: ['/tenantId']
        kind: 'Hash'
      }
    }
  }
}

// --- Static Web Apps Free (frontend + zarządzane API) ---
resource swa 'Microsoft.Web/staticSites@2024-04-01' = {
  name: '${namePrefix}-web'
  location: swaLocation
  sku: {
    name: 'Free'
    tier: 'Free'
  }
  properties: {
    // kod wgrywa GitHub Actions (deploy.yml) tokenem wdrożeniowym, bez integracji repozytorium
    allowConfigFileUpdates: true
    stagingEnvironmentPolicy: 'Disabled' // podglądy PR współdzieliłyby produkcyjną bazę
  }
}

resource swaSettings 'Microsoft.Web/staticSites/config@2024-04-01' = {
  parent: swa
  name: 'appsettings'
  properties: {
    COSMOS_ENDPOINT: cosmos.properties.documentEndpoint
    COSMOS_KEY: cosmos.listKeys().primaryMasterKey
    COSMOS_DATABASE: databaseName
    APP_ORIGIN: 'https://${swa.properties.defaultHostname}'
    COOKIE_SAMESITE: 'Strict'
  }
}

// --- Budżet: tylko powiadamia, niczego nie wyłącza ---
resource budget 'Microsoft.Consumption/budgets@2023-11-01' = if (createBudget) {
  name: '${namePrefix}-budzet'
  properties: {
    category: 'Cost'
    amount: 1
    timeGrain: 'Monthly'
    timePeriod: {
      startDate: budgetStartDate
    }
    notifications: {
      actual1pct: {
        enabled: true
        operator: 'GreaterThan'
        threshold: 1
        thresholdType: 'Actual'
        contactEmails: [budgetEmail]
      }
      actual100pct: {
        enabled: true
        operator: 'GreaterThanOrEqualTo'
        threshold: 100
        thresholdType: 'Actual'
        contactEmails: [budgetEmail]
      }
      forecast100pct: {
        enabled: true
        operator: 'GreaterThanOrEqualTo'
        threshold: 100
        thresholdType: 'Forecasted'
        contactEmails: [budgetEmail]
      }
    }
  }
}

// --- Azure Policy: w tej grupie tylko nasze typy zasobów ---
resource allowedTypes 'Microsoft.Authorization/policyAssignments@2024-04-01' = {
  name: 'panel-dozwolone-typy'
  properties: {
    displayName: 'Panel Korepetytora: tylko darmowe zasoby (SWA, Cosmos DB)'
    // wbudowana definicja „Allowed resource types”
    policyDefinitionId: '/providers/Microsoft.Authorization/policyDefinitions/a08ec900-254a-4555-9bf5-e42af04b5c5c'
    parameters: {
      listOfResourceTypesAllowed: {
        value: [
          'Microsoft.Web/staticSites'
          'Microsoft.Web/staticSites/config'
          'Microsoft.DocumentDB/databaseAccounts'
          'Microsoft.DocumentDB/databaseAccounts/sqlDatabases'
          'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers'
        ]
      }
    }
    nonComplianceMessages: [
      {
        message: 'Ta grupa zasobów jest tylko dla darmowych zasobów Panelu Korepetytora.'
      }
    ]
  }
}

output appUrl string = 'https://${swa.properties.defaultHostname}'
output staticWebAppName string = swa.name
output cosmosAccountName string = cosmos.name
