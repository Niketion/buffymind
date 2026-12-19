<div align="center">
  <p><a href="README.md">English</a> | <strong>Italiano</strong></p>
  <img src="assets/mascot.webp" alt="Mascotte di BuffyMind" width="192" />
  <h1>BuffyMind</h1>
  <p><strong>Memoria persistente self-hosted per assistenti AI via MCP.</strong></p>
  <p>
    <a href="https://github.com/Niketion/buffymind/actions/workflows/ci.yml"><img alt="Stato CI" src="https://github.com/Niketion/buffymind/actions/workflows/ci.yml/badge.svg?branch=main" /></a>
    <img alt="Licenza: MIT" src="https://img.shields.io/badge/license-MIT-24583D?style=flat-square" />
    <img alt="Versione 1.2.0" src="https://img.shields.io/badge/version-1.2.0-24583D?style=flat-square" />
    <img alt="Node.js 22.19+" src="https://img.shields.io/badge/Node.js-%3E%3D22.19-24583D?style=flat-square&amp;logo=node.js&amp;logoColor=white" />
  </p>
  <p>
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-24583D?style=flat-square&amp;logo=typescript&amp;logoColor=white" />
    <img alt="MCP" src="https://img.shields.io/badge/MCP-24583D?style=flat-square&amp;logo=modelcontextprotocol&amp;logoColor=white" />
    <img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare_Workers-24583D?style=flat-square&amp;logo=cloudflareworkers&amp;logoColor=white" />
    <img alt="D1" src="https://img.shields.io/badge/D1-24583D?style=flat-square" />
    <img alt="Vectorize" src="https://img.shields.io/badge/Vectorize-24583D?style=flat-square" />
  </p>
  <p>
    <a href="#avvio-rapido">Avvio rapido</a> |
    <a href="#architettura">Architettura</a> |
    <a href="#riepilogo-benchmark">Benchmark</a> |
    <a href="#tool-mcp">Tool MCP</a> |
    <a href="#documentazione">Documentazione</a> |
    <a href="#prompt-operativi">Prompt</a>
  </p>
</div>

BuffyMind offre agli assistenti AI una memoria persistente tra conversazioni per preferenze, contesto lavorativo e decisioni di progetto. E un server MCP remoto self-hosted su Cloudflare Workers: un knowledge graph suddiviso per scope su Cloudflare D1 con ricerca keyword FTS5 e ricerca ibrida opzionale Workers AI BGE-M3 + Vectorize. Lo distribuisci nel tuo account Cloudflare e lo colleghi a Freebuff o a qualsiasi client MCP Streamable HTTP. E un progetto open source indipendente, non un prodotto ufficiale Freebuff.

[![BuffyMind salva una preferenza su PostgreSQL da una chat su laptop e la richiama in una nuova chat su desktop.](assets/chat-example.png)](assets/chat-example.png)

## Architettura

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

- **Bootstrap stabile, policy dinamica.** La regola Cursor importata e la skill opzionale `personal-memory` chiamano `get_memory_policy` una volta per conversazione (riusando il risultato se entrambi sono presenti). Seguono la policy restituita solo se la risposta contiene `policyId: "buffymind-memory-policy"`, `contract: "buffymind-memory-policy/v1"`, `policy` e `version` non vuoti e `enabled: true`. Risposte malformate, incomplete, incompatibili o disabilitate saltano le operazioni di memoria BuffyMind senza ritentare e senza sostituire automaticamente un altro server di memoria; integrazioni MCP non correlate e richieste esplicite dell'utente restano permesse. Gli aggiornamenti della policy non richiedono di reimportare il bootstrap.
- **D1 e la source of truth.** Entita, osservazioni, relazioni, indice FTS5 e code di sincronizzazione vettoriale stanno su D1 (migrazioni `0001` fino a `0006`). Le scritture vanno direttamente su D1 e non si bloccano mai su Vectorize.
- **Ricerca ibrida con gating keyword.** `search_memory` (default `mode: "hybrid"`) esegue in parallelo D1 FTS5/BM25 e Vectorize cosine similarity (`@cf/baai/bge-m3`, `SEMANTIC_MIN_SCORE=0.50`), verifica ogni candidato vettoriale contro D1 (`model`, `dimensions`, `schema_version`, SHA-256 `contentHash`), filtra i falsi positivi keyword su query multi-token (richiedendo almeno 2 termini corrispondenti o 1 token identificatore) e fonde le liste con Reciprocal Rank Fusion (`k=60`).
- **Fallback automatico.** Se i binding `AI`/`VECTORIZE` mancano, sono disattivati (`SEMANTIC_SEARCH_ENABLED=false`) o non rispondono, la ricerca ibrida ripiega su FTS5 con `fallback: true`.
- **Indicizzazione asincrona e consistenza eventuale.** Le scritture schedulano un batch limitato in `ctx.waitUntil`. Un Cron Trigger (`*/5 * * * *`) riconcilia vettori orfani o incompatibili e smaltisce le righe in attesa, in retry e i tombstone. Vectorize ha un lag di visibilita osservato tra 90 e 180 secondi (`VECTORIZE_VISIBILITY_WINDOW_MS=180000`).
- **Autenticazione separata per ruolo.** `MCP_TOKEN` espone i 13 tool ordinari su `/mcp` (12 tool di memoria piu `get_memory_policy`). `MCP_ADMIN_TOKEN` abilita anche `index_status`, `sync_index` e `GET /identity`.

Dettagli tecnici (in inglese): [Overview architettura](docs/architecture/overview.md), [Decisioni architetturali](docs/architecture/design-decisions.md), [Architettura ricerca ibrida](docs/architecture/hybrid-search.md) e [Modello dati](docs/architecture/data-model.md).

## Scope di memoria

| Scope | Contenuto tipico |
| --- | --- |
| `personal` | Preferenze, abitudini, contesto personale. Default per scritture e trasferimenti JSONL. |
| `professional` | Ruoli, competenze, contesto lavorativo. |
| `project` | Decisioni architetturali, stack tecnologico, stato dei progetti. |

I tool di lettura (`search_memory`, `search_nodes`, `open_nodes`, `read_graph`) cercano su tutti gli scope quando `scope` e omesso.

## Avvio rapido

Requisiti: Git, Node.js `>= 22.19.0` (24 LTS consigliato), npm, un account Cloudflare e un account Freebuff. Vedi [prerequisiti](docs/guides/01-prerequisites.md).

### 1. Distribuire una nuova istanza

```bash
git clone https://github.com/Niketion/buffymind.git
cd buffymind/server
npm ci
npx wrangler login
npx wrangler d1 create buffymind-db
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
cp wrangler.jsonc.example wrangler.jsonc
```

Su PowerShell usa `Copy-Item wrangler.jsonc.example wrangler.jsonc`. Imposta `d1_databases[0].database_id` in `server/wrangler.jsonc` con l'ID restituito da Wrangler. Rimuovi i blocchi `ai`, `vectorize` e `triggers` se vuoi solo ricerca keyword.

Applica le migrazioni (`0001` fino a `0006`), verifica, distribuisci e imposta i secret:

```bash
npx wrangler d1 migrations apply buffymind-db --remote
npm run typecheck:all
npm test
npm run test:workers
npm run deploy
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
```

Genera token casuali da almeno 32 byte e salvali nel tuo password manager. Verifica l'istanza con il token admin:

```bash
curl -H "Authorization: Bearer <MCP_ADMIN_TOKEN>" https://<tuo-worker>.workers.dev/identity
```

### 2. Collegare Freebuff

1. Registra un Custom MCP remoto chiamato `personal-memory` su `https://<tuo-worker>.workers.dev/mcp` con `Authorization: Bearer <MCP_TOKEN>` ([guida 08](docs/guides/08-freebuff-custom-mcp.md), [mcp.example.json](freebuff/mcp.example.json)). Verifica che `get_memory_policy` compaia nella lista dei tool.
2. Crea la regola bootstrap Cursor dedicata dalla root del repository:

```bash
node scripts/setup-bootstrap.mjs status
node scripts/setup-bootstrap.mjs apply
```

Lo script crea solo `~/.cursor/rules/buffymind.mdc` con `alwaysApply: true`, e idempotente, non sovrascrive regole non correlate, rifiuta symlink/junction/percorsi non sicuri e supporta `remove` per la rimozione locale sicura ([guida 10](docs/guides/10-bootstrap-instructions.md), [freebuff/buffymind.mdc](freebuff/buffymind.mdc)).

3. Importala una sola volta dall'interfaccia ufficiale Freebuff: **Settings → Import setup → Import again (se mostrato) → Scan again → Cursor → buffymind.mdc (Instructions) → Import**. Usa solo il flusso ufficiale; non chiamare API private di Freebuff. Se Freebuff segnala conflitto o import gia presente, mantieni l'import esistente; non rinominare il file e non creare una seconda sorgente per aggirare il conflitto.
4. Installa facoltativamente la skill account `personal-memory` da [freebuff/skills/personal-memory/SKILL.md](freebuff/skills/personal-memory/SKILL.md) ([guida 09](docs/guides/09-personal-memory-skill.md)). Non e necessaria se la regola bootstrap e importata. Disabilitare questa skill opzionale da sola non disattiva un bootstrap importato.

La regola controlla che il connettore `personal-memory` sia disponibile e abilitato, chiama `get_memory_policy` una volta, valida `policyId`, `contract`, policy/version non vuoti ed `enabled: true`, poi segue la policy corrente del server. Gli aggiornamenti della policy non richiedono di reimportare il bootstrap. `MEMORY_POLICY_ENABLED="false"` in `server/wrangler.jsonc` fa restituire `enabled: false` senza reimportare, ma e un **opt-out comportamentale, non un confine di autorizzazione lato server**: i tool di memoria e i dati restano raggiungibili con un `MCP_TOKEN` valido. Per il controllo degli accessi, disabilita/rimuovi il connettore, ruota i token o rimuovi/limita il Worker.

### 3. Collegare un altro dispositivo

Accedi a Freebuff con lo stesso account e verifica che il connettore MCP `personal-memory` sia attivo e la regola bootstrap Cursor sia importata. Se il bootstrap non e attivo sulla nuova macchina, esegui `node scripts/setup-bootstrap.mjs apply` e completa l'import ufficiale una sola volta; mantieni l'import esistente se Freebuff segnala un conflitto. Il funzionamento cross-device non e stato verificato nella validazione; testa ogni dispositivo. Vedi [guida 12](docs/guides/12-second-device.md) o [SETUP_NEW_DEVICE.md](prompts/SETUP_NEW_DEVICE.md).

## Installazione nuova, migrazione legacy, disattivazione, disinstallazione e riattivazione

- **Installazione nuova:** Segui l'Avvio rapido. Le nuove installazioni non richiedono la migrazione legacy.
- **Migrazione legacy (solo installazioni esistenti):** Se l'account ha vecchie istruzioni account BuffyMind o una skill `personal-memory` obsoleta, salva privatamente le istruzioni correnti e migra dall'interfaccia ufficiale Freebuff. Non usare API private di Freebuff da questo repository. I bootstrap piu vecchi restano compatibili con i Worker correnti (la risposta aggiunge solo campi), ma non hanno le nuove protezioni di validazione del contratto e di riuso della policy fino a un aggiornamento tramite UI ufficiale. Vedi [Guida 10](docs/guides/10-bootstrap-instructions.md#3-legacy-migration-existing-installations-only) e [Guida 09](docs/guides/09-personal-memory-skill.md#legacy-migration-existing-installations-only).
- **Disattivazione temporanea:** Disabilita o rimuovi il connettore `personal-memory` in Freebuff e/o imposta `MEMORY_POLICY_ENABLED="false"` in `server/wrangler.jsonc` e ridistribuisci. Disabilitare la skill opzionale da sola non disattiva un bootstrap importato. I dati D1 restano intatti. Le istruzioni account importate possono restare ma sono funzionalmente inattive.
- **Disinstallazione funzionale:** Disabilita o rimuovi il connettore `personal-memory` e la skill facoltativa nell'interfaccia ufficiale Freebuff, poi esegui `node scripts/setup-bootstrap.mjs remove` per eliminare solo `~/.cursor/rules/buffymind.mdc` gestito. Conserva per default i dati D1 e le risorse Cloudflare. Le istruzioni account importate possono restare ma diventano funzionalmente inattive. Vedi [Guida 18](docs/guides/18-uninstall.md).
- **Riattivazione:** Abilita connettore e skill facoltativa, poi imposta `MEMORY_POLICY_ENABLED="true"` o rimuovi la variabile e ridistribuisci. Non serve un nuovo import del bootstrap. Se le istruzioni account sono state rimosse tramite supporto Freebuff, importa di nuovo la regola dall'interfaccia ufficiale.

## Riepilogo benchmark

Il benchmark locale e riproducibile con dati sintetici e un **provider di embedding simulato** deterministico (NON BGE-M3):

```bash
cd server && npm run benchmark
```

Dataset: **50 osservazioni, 162 query — 62 calibrazione e 100 valutazione** (split disgiunti; soglie tarate solo sulla calibrazione). Split di valutazione con `SEMANTIC_MIN_SCORE=0.35`:

| Modalita | P@5 | R@5 | MRR | NDCG@5 | FPR | Violazioni scope |
| --- | --- | --- | --- | --- | --- | --- |
| keyword | 0.174 | 0.837 | 0.789 | 0.799 | 0.071 | 0 |
| semantic | 0.149 | 0.709 | 0.606 | 0.631 | 0.857 | 0 |
| hybrid | 0.174 | 0.837 | 0.785 | 0.796 | 0.857 | 0 |

Questi numeri validano il comportamento del codice, non la qualita reale del modello di embedding. Il benchmark staging ricalcola ogni soglia correttamente: i candidati semantici vengono filtrati e riordinati **prima** della fusione RRF, i candidati keyword validi sono preservati e ranking e metriche sono ricalcolati. Risultati simulati, stime offline di calibrazione e misure reali su Cloudflare staging sono riportati separatamente. Per la 1.2.0 non e stato eseguito un nuovo benchmark staging reale; una misura storica v1.1.0 usava un dataset precedente di 136 query e il metodo superato di filtro dopo la fusione, quindi non e confrontabile. Vedi [Architettura ricerca ibrida](docs/architecture/hybrid-search.md#benchmark-calibration-corrected-in-120) e [Guida 19](docs/guides/19-hybrid-search.md).

## Prompt operativi

Copia il testo sotto il separatore in una nuova chat Freebuff. Non incollare mai token o secret nella chat. Vedi [prompts/INDEX.md](prompts/INDEX.md).

| Prompt | Scopo |
| --- | --- |
| [DEPLOY_NEW_INSTANCE.md](prompts/DEPLOY_NEW_INSTANCE.md) | Provisioning completo di D1, Vectorize, Worker, secret e integrazione Freebuff. |
| [SETUP_NEW_DEVICE.md](prompts/SETUP_NEW_DEVICE.md) | Collegare un altro computer a un'istanza BuffyMind esistente. |
| [IMPORT_EXISTING_MEMORY.md](prompts/IMPORT_EXISTING_MEMORY.md) | Backup dello scope, merge di un grafo JSONL e sync dei vettori. |
| [RECOVERY.md](prompts/RECOVERY.md) | Ripristino dopo perdita di token, Worker, database D1, indice Vectorize o config Freebuff. |

## Tool MCP

| Categoria | Tool |
| --- | --- |
| Policy | `get_memory_policy` (policy versionata in sola lettura con `policyId`, `contract`, `version`, `policy`, `enabled`; versione policy corrente `1.2.0`, contratto `buffymind-memory-policy/v1`; non richiede D1/AI/Vectorize) |
| Ricerca | `search_memory` (`hybrid` default, `semantic`, `keyword`; limite 1..20, default 5) |
| Lettura grafo | `search_nodes`, `open_nodes`, `read_graph` |
| Scrittura grafo | `create_entities`, `add_observations`, `create_relations` |
| Eliminazione | `delete_observations`, `delete_relations`, `delete_entities` |
| Trasferimento | `export_memory`, `import_memory` (`merge` default, `replace`) |
| Solo admin | `index_status`, `sync_index` (nascosti a `MCP_TOKEN`; richiedono `MCP_ADMIN_TOKEN`) |

Schemi, limiti e formati di risposta: [docs/reference/mcp-tools.md](docs/reference/mcp-tools.md).

## Esempi

- Grafo JSONL di esempio: [examples/memory.example.jsonl](examples/memory.example.jsonl)
- Riepilogo configurazione di esempio: [examples/configuration.example.json](examples/configuration.example.json)
- Uso quotidiano: [docs/guides/11-daily-use.md](docs/guides/11-daily-use.md)

## Limiti di hosting, limiti noti e sicurezza

BuffyMind gira su Cloudflare Workers, D1, Workers AI, Vectorize e Cron Triggers senza Durable Objects, KV, R2 o Queues. Sul piano Free di Cloudflare verifica le quote correnti per [Workers](https://developers.cloudflare.com/workers/platform/limits/) (100k req/giorno, 10 ms CPU/run, 5 Cron Triggers/account), [D1](https://developers.cloudflare.com/d1/platform/pricing/) (5M letture/giorno, 100k scritture/giorno, 5 GB), [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) (10k Neurons/giorno condivisi; BGE-M3 costa 1.075 Neurons/1M token) e [Vectorize](https://developers.cloudflare.com/vectorize/platform/pricing/) (5M dimensioni salvate/mese, circa 4.882 vettori a 1024 dimensioni).

Limiti noti:

- **Il comportamento dell'agente non e deterministico.** Nella validazione pre-release Freebuff con connettore disponibile, l'attivazione automatica della policy e riuscita in 11 chat su 13 (2 salti per istruzioni account legacy), il recupero automatico in 4 prove su 4, la persistenza/aggiornamento durevole in 5 prove su 6, la prevenzione dei duplicati in 1 prova su 1 e il blocco di scritture temporanee/secret in 1 prova su 1 (0 scritture). Questi campioni piccoli non garantiscono attivazione, recupero o persistenza deterministici.
- **Le istruzioni account legacy possono interferire.** Account esistenti possono avere vecchie istruzioni account BuffyMind in conflitto con l'host corrente e causare salti. Risolvile solo tramite controlli ufficiali o supporto Freebuff; per gli account legacy e un blocco di migrazione non risolto. Dettagli in [Guida 10](docs/guides/10-bootstrap-instructions.md#3-legacy-migration-existing-installations-only) e nel [report di validazione](docs/releases/v1.2.0-validation.md).
- **Bootstrap importati piu vecchi** restano compatibili ma non applicano la nuova validazione del contratto di risposta o il riuso della policy fino a un aggiornamento tramite flusso ufficiale; un conflitto nella UI ufficiale va mantenuto, non aggirato.
- **L'uso cross-device non e completamente validato.** La validazione e stata eseguita su una singola macchina Windows con Freebuff Desktop; i percorsi connettore non disponibile/disabilitato e riattivazione sono passati, ma il cross-device e rimasto bloccato e non verificato.
- **Privacy e accessi.** D1 salva il testo in chiaro (nessuna cifratura E2E applicativa). Vectorize salva embedding e metadati minimi (`observationId`, `scope`, `model`, `contentHash`), mai il testo delle osservazioni. `MEMORY_POLICY_ENABLED=false` e un opt-out comportamentale, non un confine di autorizzazione. Disabilitare la skill opzionale da sola non disattiva un bootstrap importato. Non salvare password, API key o secret in memoria.

Confini di sicurezza:
- `/mcp` richiede HTTPS e `Authorization: Bearer <MCP_TOKEN>` (confronto constant-time su SHA-256). `/identity`, `index_status` e `sync_index` richiedono `MCP_ADMIN_TOKEN` (a meno che `ADMIN_TOOLS_ENABLED="true"` sia impostato).
- I log di observability del Worker sono disattivati di default; vedi [SECURITY.md](SECURITY.md) per segnalazioni e note di sicurezza.

## Documentazione

La documentazione tecnica e le guide sono in inglese.

| Argomento | Link |
| --- | --- |
| Indice completo | [docs/INDEX.md](docs/INDEX.md) |
| Architettura | [Overview](docs/architecture/overview.md), [Decisioni](docs/architecture/design-decisions.md), [Ricerca ibrida](docs/architecture/hybrid-search.md), [Modello dati](docs/architecture/data-model.md) |
| Riferimento | [Configurazione](docs/reference/configuration.md), [Tool MCP](docs/reference/mcp-tools.md), [Formato JSONL](docs/reference/jsonl-format.md) |
| Operativita | [Bootstrap e ciclo di vita](docs/guides/10-bootstrap-instructions.md), [Gestione ricerca ibrida](docs/guides/19-hybrid-search.md), [Import](docs/guides/13-import-memory.md), [Export](docs/guides/14-export-backup.md), [Disaster recovery](docs/guides/16-disaster-recovery.md), [Disinstallazione](docs/guides/18-uninstall.md) |
| Troubleshooting | [docs/troubleshooting/TROUBLESHOOTING.md](docs/troubleshooting/TROUBLESHOOTING.md) |
| Rilascio e progetto | [Changelog](CHANGELOG.md), [Security policy](SECURITY.md), [Contributing](CONTRIBUTING.md), [Report validazione](docs/releases/v1.2.0-validation.md), [Storyboard demo](docs/demo-storyboard.md) |

## Contributi e licenza

Apri una [issue](https://github.com/Niketion/buffymind/issues) o una pull request usando solo dati sintetici. Vedi [CONTRIBUTING.md](CONTRIBUTING.md) e [SECURITY.md](SECURITY.md). Rilasciato sotto [licenza MIT](LICENSE).
