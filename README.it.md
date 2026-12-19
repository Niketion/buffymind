<div align="center">
  <p><a href="README.md">English</a> | <strong>Italiano</strong></p>
  <img src="assets/mascot.webp" alt="Mascotte di BuffyMind" width="192" />
  <h1>BuffyMind</h1>
  <p>Memoria persistente self-hosted per assistenti AI via MCP.</p>
  <p>
    <a href="https://github.com/Niketion/buffymind/actions/workflows/ci.yml"><img alt="Stato CI" src="https://github.com/Niketion/buffymind/actions/workflows/ci.yml/badge.svg?branch=main" /></a>
    <img alt="Licenza: MIT" src="https://img.shields.io/badge/license-MIT-24583D?style=flat-square" />
    <img alt="Versione 1.2.0" src="https://img.shields.io/badge/version-1.2.0-24583D?style=flat-square" />
    <img alt="Node.js 22.19+" src="https://img.shields.io/badge/Node.js-%3E%3D22.19-24583D?style=flat-square&amp;logo=node.js&amp;logoColor=white" />
  </p>
  <p>
    <a href="docs/GETTING_STARTED.md">Guida introduttiva</a> |
    <a href="#come-funziona">Come funziona</a> |
    <a href="#installazione">Installazione</a> |
    <a href="#installare-con-un-agente-ai">Prompt per agenti AI</a> |
    <a href="#documentazione">Documentazione</a>
  </p>
</div>

## Che cos'e BuffyMind?

BuffyMind e un server MCP remoto self-hosted eseguito su Cloudflare Workers. Salva un knowledge graph suddiviso per scope su Cloudflare D1, supporta ricerca keyword full-text (FTS5) e ricerca semantica ibrida opzionale (Workers AI BGE-M3 + Cloudflare Vectorize), e si collega a Freebuff o a qualsiasi client MCP Streamable HTTP.

Lo distribuisci nel tuo account Cloudflare. BuffyMind e un progetto open source indipendente e non e un prodotto ufficiale Freebuff.

[![BuffyMind salva una preferenza su PostgreSQL da una chat su laptop e la richiama in una nuova chat su desktop.](assets/chat-example.png)](assets/chat-example.png)

## Quale problema risolve?

Ogni nuova chat con un assistente AI riparte da zero. Ti ritrovi a ripetere preferenze di scrittura, stack tecnologico, decisioni architetturali e contesto di lavoro in ogni conversazione.

BuffyMind conserva i fatti durevoli in un database privato sotto il tuo controllo, organizzandoli in tre scope separati:

| Scope | Contenuto tipico |
| --- | --- |
| `personal` | Preferenze, abitudini, stile di comunicazione, obiettivi personali (default per scritture ed export). |
| `professional` | Ruolo, competenze, contesto lavorativo, colleghi, clienti. |
| `project` | Decisioni architetturali, scelte di stack, stato dei progetti. |

I tool di lettura (`search_memory`, `search_nodes`, `open_nodes`, `read_graph`) cercano su tutti gli scope quando il parametro `scope` e omesso.

## Come funziona

```mermaid
flowchart LR
    Chat["Chat Freebuff"] --> BS["Bootstrap importato / skill opzionale"]
    BS -->|"get_memory_policy una volta"| Worker["Cloudflare Worker (/mcp, /identity)"]
    BS -->|"tool di memoria solo se valido + abilitato"| Engine
    subgraph Worker
        Policy["Policy dinamica (policyId, contract, version, enabled)"]
        Engine["Motore memoria (tool + ricerca ibrida)"]
    end
    BS --> Policy
    Worker --> D1[("Cloudflare D1 (source of truth)")]
    Engine --> D1
    Engine --> AI["Workers AI (@cf/baai/bge-m3)"]
    Engine --> V[("Cloudflare Vectorize (1024d cosine)")]
    D1 --> FTS["Indice keyword FTS5"]
    D1 --> Q["Vector outbox, delete queue, tombstones"]
    Q -->|"waitUntil + Cron (*/5 * * * * )"| AI
    Q --> V
    classDef service fill:#24583d,stroke:#74ae5a,color:#fff
    class Worker,D1,Policy,Engine service
```

- **Cloudflare D1 e la source of truth.** Entita, osservazioni, relazioni, indice keyword FTS5 e code di sincronizzazione vivono su D1. Le scritture vanno direttamente su D1 senza bloccarsi su Vectorize.
- **Ricerca ibrida con fallback automatico.** `search_memory` esegue in parallelo D1 FTS5/BM25 e Vectorize cosine similarity (`@cf/baai/bge-m3`, `SEMANTIC_MIN_SCORE=0.50`), verifica ogni candidato vettoriale contro D1, filtra i falsi positivi keyword su query multi-termine e fonde i risultati con Reciprocal Rank Fusion (`k=60`). Se i binding semantici mancano o non rispondono, ripiega automaticamente sulla ricerca keyword (`fallback: true`).
- **Indicizzazione vettoriale asincrona.** Le scritture avviano un batch limitato in `ctx.waitUntil()`, mentre un Cron Trigger ogni 5 minuti smaltisce le code residue e i tombstone. La ricerca keyword e immediata; la visibilita in Vectorize richiede di norma 90-180 secondi.
- **Bootstrap stabile e policy gestita dal server.** Importi una sola volta in Freebuff una piccola regola Cursor (`~/.cursor/rules/buffymind.mdc`; non serve avere Cursor installato). All'inizio di ogni nuova chat, la regola chiama `get_memory_policy` una volta per leggere le istruzioni aggiornate dal Worker. Gli aggiornamenti della policy non richiedono di reimportare la regola.
- **Autenticazione separata per ruolo.** `MCP_TOKEN` da a Freebuff accesso ai 13 tool ordinari (12 tool di memoria piu `get_memory_policy`). `MCP_ADMIN_TOKEN` e riservato alla CLI di amministrazione (`index_status`, `sync_index`, `GET /identity`).

## Installazione

### Prima volta con Cloudflare o MCP?

Segui la **[Guida introduttiva completa (in inglese)](docs/GETTING_STARTED.md)**. Accompagna passo dopo passo dall'installazione di Git e Node.js fino alla verifica del salvataggio e richiamo in Freebuff, con comandi per Windows PowerShell e macOS/Linux.

### Avvio rapido per sviluppatori esperti

Requisiti: Git, Node.js `>= 22.19.0` (24 LTS consigliato), npm, un account Cloudflare gratuito e Freebuff.

```bash
git clone https://github.com/Niketion/buffymind.git
cd buffymind/server
npm ci
npx wrangler login
npx wrangler d1 create buffymind-db
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
cp wrangler.jsonc.example wrangler.jsonc   # PowerShell: Copy-Item wrangler.jsonc.example wrangler.jsonc
```

Inserisci il `database_id` del tuo database D1 in `server/wrangler.jsonc` (rimuovi i blocchi `ai`, `vectorize` e `triggers` se vuoi solo la ricerca keyword). Poi applica le migrazioni, verifica, distribuisci e imposta i secret:

```bash
npx wrangler d1 migrations apply buffymind-db --remote
npm run typecheck:all
npm test
npm run test:workers
npm run deploy
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
```

Poi collega Freebuff:

1. Registra un Custom MCP chiamato `personal-memory` su `https://<tuo-worker>.workers.dev/mcp` con header `Authorization: Bearer <MCP_TOKEN>` ([configurazione di esempio](freebuff/mcp.example.json)).
2. Dalla root del repository, crea la regola bootstrap locale:

```bash
cd ..
node scripts/setup-bootstrap.mjs status
node scripts/setup-bootstrap.mjs apply
```

3. Importala una sola volta da Freebuff: **Settings > Import setup > Import again (se mostrato) > Scan again > Cursor > buffymind.mdc (Instructions) > Import**.

Per collegare un secondo computer a un'istanza gia attiva, vedi [Connect a Second Device](docs/guides/second-device.md).

## Installare con un agente AI

Se preferisci farti guidare da Freebuff o da un altro agente di coding, copia il testo sotto il separatore in **[prompts/DEPLOY_NEW_INSTANCE.md](prompts/DEPLOY_NEW_INSTANCE.md)** in una nuova chat. Non incollare mai token o secret in chat.

| Prompt | Scopo |
| --- | --- |
| [DEPLOY_NEW_INSTANCE.md](prompts/DEPLOY_NEW_INSTANCE.md) | Configurare da zero Worker, database D1, indice Vectorize, secret e integrazione Freebuff. |
| [SETUP_NEW_DEVICE.md](prompts/SETUP_NEW_DEVICE.md) | Collegare un altro computer a un'istanza BuffyMind gia esistente. |
| [IMPORT_EXISTING_MEMORY.md](prompts/IMPORT_EXISTING_MEMORY.md) | Fare il backup di uno scope, importare un grafo JSONL e sincronizzare i vettori. |
| [RECOVERY.md](prompts/RECOVERY.md) | Diagnosticare e ripristinare token, Worker, D1, Vectorize o configurazione Freebuff. |

Vedi [prompts/INDEX.md](prompts/INDEX.md) per istruzioni d'uso e regole di sicurezza.

## Documentazione

Indice completo (guide e riferimenti tecnici sono in inglese): **[docs/INDEX.md](docs/INDEX.md)**

| Sezione | Documenti |
| --- | --- |
| Per iniziare | [Getting Started Guide](docs/GETTING_STARTED.md), [Prompt pronti all'uso](prompts/INDEX.md) |
| Guide utente | [Uso quotidiano](docs/guides/daily-use.md), [Bootstrap e ciclo di vita](docs/guides/bootstrap-and-lifecycle.md), [Secondo dispositivo](docs/guides/second-device.md), [Import ed export](docs/guides/import-and-export.md), [Aggiornamento e rollback](docs/guides/update-and-rollback.md), [Gestione ricerca ibrida](docs/guides/hybrid-search-operations.md), [Disaster recovery](docs/guides/disaster-recovery.md), [Disinstallazione](docs/guides/uninstall.md), [Troubleshooting](docs/troubleshooting/TROUBLESHOOTING.md) |
| Documentazione tecnica | [Architettura](docs/architecture/overview.md), [Modello dati](docs/architecture/data-model.md), [Architettura ricerca ibrida](docs/architecture/hybrid-search.md), [Decisioni architetturali](docs/architecture/design-decisions.md), [Riferimento tool MCP](docs/reference/mcp-tools.md), [Riferimento configurazione](docs/reference/configuration.md), [Formato JSONL](docs/reference/jsonl-format.md) |
| Esempi e rilascio | [Esempio JSONL](examples/memory.example.jsonl), [Configurazione di esempio](examples/configuration.example.json), [Changelog](CHANGELOG.md), [Security Policy](SECURITY.md), [Contributing](CONTRIBUTING.md), [Report validazione v1.2.0](docs/releases/v1.2.0-validation.md) |

## Limiti noti e sicurezza

- **Quote del piano Free di Cloudflare:** BuffyMind usa solo Workers, D1, Workers AI, Vectorize e 1 Cron Trigger (nessun Durable Object, KV, R2 o Queue). Controlla le quote correnti di Cloudflare prima di un uso intenso.
- **Comportamento probabilistico dell'agente:** Gli assistenti AI non seguono le istruzioni in modo deterministico. Nella validazione pre-release su una singola macchina Windows, l'attivazione automatica della policy e riuscita in 11 chat su 13 (2 salti dovuti a istruzioni account legacy), il recupero in 4 prove su 4 e salvataggio/aggiornamento in 5 prove su 6. Il comportamento cross-device non e stato verificato nella validazione. Vedi il [report di validazione v1.2.0](docs/releases/v1.2.0-validation.md).
- **Il benchmark locale usa embedding simulati:** `cd server && npm run benchmark` gira con un provider di embedding simulato deterministico (non BGE-M3) su 50 osservazioni sintetiche e 162 query (62 calibrazione, 100 valutazione) per verificare il codice. Per la v1.2.0 non e stato eseguito un nuovo benchmark staging reale su Cloudflare. Vedi [Hybrid Search Architecture](docs/architecture/hybrid-search.md#benchmark-calibration-corrected-in-120).
- **Testo in chiaro su D1:** I testi in memoria sono salvati in chiaro su Cloudflare D1 (nessuna cifratura end-to-end applicativa). Vectorize salva solo gli embedding e metadati minimi, mai il testo grezzo. Non salvare password, API key o secret in memoria.
- **Opt-out comportamentale vs controllo accessi:** Impostare `MEMORY_POLICY_ENABLED="false"` dice ai client conformi di saltare le operazioni di memoria senza reimportare il bootstrap, ma non e un confine di autorizzazione lato server. Per bloccare davvero l'accesso, disabilita/rimuovi il connettore, ruota o elimina `MCP_TOKEN`, oppure rimuovi il Worker. Vedi [SECURITY.md](SECURITY.md).

## Contributi e licenza

Apri una [issue](https://github.com/Niketion/buffymind/issues) o una pull request usando solo dati sintetici. Vedi [CONTRIBUTING.md](CONTRIBUTING.md) e [SECURITY.md](SECURITY.md). Rilasciato con [licenza MIT](LICENSE).
