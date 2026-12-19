<div align="center">
  <p><a href="README.md">English</a> | <strong>Italiano</strong></p>
  <img src="assets/mascot.webp" alt="Mascotte di BuffyMind" width="192" />
  <h1>BuffyMind</h1>
  <p><strong>Memoria persistente self-hosted per assistenti AI via MCP.</strong></p>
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
    <a href="#tool-mcp">Tool MCP</a> |
    <a href="#documentazione">Documentazione</a> |
    <a href="#prompt-operativi">Prompt</a>
  </p>
</div>

BuffyMind e un server MCP remoto su Cloudflare Workers che salva un knowledge graph suddiviso per scope (entita, osservazioni, relazioni) su Cloudflare D1 e recupera le osservazioni con ricerca ibrida (D1 FTS5/BM25 + Workers AI BGE-M3 + Vectorize). Lo distribuisci nel tuo account Cloudflare e lo colleghi a Freebuff (o a qualsiasi client MCP Streamable HTTP) da piu dispositivi.

[![BuffyMind salva una preferenza su PostgreSQL da una chat su laptop e la richiama in una nuova chat su desktop.](assets/chat-example.png)](assets/chat-example.png)

## Architettura

```mermaid
flowchart LR
    Clients["Freebuff / client MCP"] -->|"HTTPS + Bearer"| Worker["Cloudflare Worker (/mcp, /identity)"]
    Worker --> D1[("Cloudflare D1 (source of truth)")]
    Worker --> AI["Workers AI (@cf/baai/bge-m3)"]
    Worker --> V[("Cloudflare Vectorize (1024d cosine)")]
    D1 --> FTS["Indice keyword FTS5"]
    D1 --> Q["Vector outbox, delete queue, tombstones"]
    Q -->|"waitUntil + Cron (*/5 * * * *)"| AI
    Q --> V
    classDef service fill:#24583d,stroke:#74ae5a,color:#fff
    class Worker,D1 service
```

- **D1 e la source of truth.** Entita, osservazioni, relazioni, indice FTS5 e code di sincronizzazione vettoriale stanno su D1 (migrazioni `0001` fino a `0006`). Le scritture vanno direttamente su D1 e non si bloccano mai su Vectorize.
- **Ricerca ibrida con gating keyword.** `search_memory` (default `mode: "hybrid"`) esegue in parallelo D1 FTS5/BM25 e Vectorize cosine similarity (`@cf/baai/bge-m3`, `SEMANTIC_MIN_SCORE=0.50`), verifica ogni candidato vettoriale contro D1 (`model`, `dimensions`, `schema_version`, SHA-256 `contentHash`), filtra i falsi positivi keyword su query multi-token (richiedendo almeno 2 termini corrispondenti o 1 token identificatore) e fonde le liste con Reciprocal Rank Fusion (`k=60`).
- **Fallback automatico.** Se i binding `AI`/`VECTORIZE` mancano, sono disattivati (`SEMANTIC_SEARCH_ENABLED=false`) o non rispondono, la ricerca ibrida ripiega su FTS5 con `fallback: true`.
- **Indicizzazione asincrona e consistenza eventuale.** Le scritture schedulano un batch limitato in `ctx.waitUntil`. Un Cron Trigger (`*/5 * * * *`) riconcilia vettori orfani o incompatibili e smaltisce le righe in attesa, in retry e i tombstone. Vectorize ha un lag di visibilita osservato tra 90 e 180 secondi (`VECTORIZE_VISIBILITY_WINDOW_MS=180000`).
- **Autenticazione separata per ruolo.** `MCP_TOKEN` espone i 13 tool ordinari su `/mcp` (12 tool di memoria piu `get_memory_policy`). `MCP_ADMIN_TOKEN` abilita anche `index_status`, `sync_index` e `GET /identity`.

Dettagli tecnici (in inglese): [Overview architettura](docs/architecture/overview.md), [Architettura ricerca ibrida](docs/architecture/hybrid-search.md) e [Modello dati](docs/architecture/data-model.md).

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

BuffyMind e un progetto open source indipendente e non e un prodotto ufficiale Freebuff.

1. Registra un Custom MCP remoto chiamato `personal-memory` su `https://<tuo-worker>.workers.dev/mcp` con `Authorization: Bearer <MCP_TOKEN>` ([guida 08](docs/guides/08-freebuff-custom-mcp.md), [mcp.example.json](freebuff/mcp.example.json)). Verifica che `get_memory_policy` compaia nella lista dei tool.
2. Crea la regola bootstrap Cursor dedicata dalla root del repository:

```bash
node scripts/setup-bootstrap.mjs status
node scripts/setup-bootstrap.mjs apply
```

Lo script crea solo `~/.cursor/rules/buffymind.mdc` con `alwaysApply: true`, e idempotente, non sovrascrive regole non correlate e supporta `remove` per la rimozione locale sicura ([guida 10](docs/guides/10-bootstrap-instructions.md), [freebuff/buffymind.mdc](freebuff/buffymind.mdc)).

3. Importala una sola volta dall'interfaccia ufficiale Freebuff: **Settings → Import setup → Import again (se mostrato) → Scan again → Cursor → buffymind.mdc (Instructions) → Import**. Usa solo il flusso ufficiale; non chiamare API private di Freebuff. Se Freebuff segnala conflitto o import gia presente, mantieni l'import esistente; non rinominare il file e non creare una seconda sorgente per aggirare il conflitto.
4. Installa facoltativamente la skill account `personal-memory` da [freebuff/skills/personal-memory/SKILL.md](freebuff/skills/personal-memory/SKILL.md) ([guida 09](docs/guides/09-personal-memory-skill.md)). Non e necessaria se la regola bootstrap e importata.

La regola controlla prima che il connettore `personal-memory` sia disponibile e abilitato. Poi chiama `get_memory_policy` una volta e segue la policy corrente del server. Se il connettore non e disponibile, `get_memory_policy` manca o fallisce, oppure la policy restituisce `enabled: false`, l'assistente salta tutte le operazioni di memoria BuffyMind, continua normalmente, non riprova e non usa altri server di memoria. Aggiornamenti e disattivazione sono serviti da `get_memory_policy` e non richiedono un nuovo import del bootstrap. `MEMORY_POLICY_ENABLED="true"` (default) in `server/wrangler.jsonc` abilita la policy; `"false"` la disattiva senza reimportare.

### 3. Collegare un altro dispositivo

Accedi a Freebuff con lo stesso account e verifica che il connettore MCP `personal-memory` sia attivo e la regola bootstrap Cursor sia importata. Se il bootstrap non e attivo sulla nuova macchina, esegui `node scripts/setup-bootstrap.mjs apply` e completa l'import ufficiale una sola volta; mantieni l'import esistente se Freebuff segnala un conflitto. Non creare un secondo Worker o database D1. Vedi [guida 12](docs/guides/12-second-device.md) o [SETUP_NEW_DEVICE.md](prompts/SETUP_NEW_DEVICE.md).

## Installazione nuova, migrazione legacy, disattivazione, disinstallazione e riattivazione

- **Installazione nuova:** Segui l'Avvio rapido. Le nuove installazioni non richiedono la migrazione legacy.
- **Migrazione legacy (solo installazioni esistenti):** Se l'account ha vecchie istruzioni account BuffyMind o una skill `personal-memory` obsoleta, salva privatamente le istruzioni correnti e migra dall'interfaccia ufficiale Freebuff. Non usare API private di Freebuff da questo repository. Vedi [Guida 10](docs/guides/10-bootstrap-instructions.md#legacy-migration-existing-installations-only) e [Guida 09](docs/guides/09-personal-memory-skill.md#legacy-migration-existing-installations-only).
- **Disattivazione temporanea:** Disabilita o rimuovi il connettore `personal-memory` in Freebuff, disabilita la skill facoltativa, oppure imposta `MEMORY_POLICY_ENABLED="false"` in `server/wrangler.jsonc` e ridistribuisci. I dati D1 restano intatti. Le istruzioni account importate possono restare ma sono funzionalmente inattive.
- **Disinstallazione funzionale:** Disabilita o rimuovi il connettore `personal-memory` e la skill facoltativa nell'interfaccia ufficiale Freebuff, poi esegui `node scripts/setup-bootstrap.mjs remove` per eliminare solo `~/.cursor/rules/buffymind.mdc` gestito. Conserva per default i dati D1 e le risorse Cloudflare. Le istruzioni account importate possono restare ma diventano funzionalmente inattive. Vedi [Guida 18](docs/guides/18-uninstall.md).
- **Riattivazione:** Abilita connettore e skill facoltativa, poi imposta `MEMORY_POLICY_ENABLED="true"` o rimuovi la variabile e ridistribuisci. Non serve un nuovo import del bootstrap. Se le istruzioni account sono state rimosse tramite supporto Freebuff, importa di nuovo la regola dall'interfaccia ufficiale.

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
| Policy | `get_memory_policy` (policy versionata in sola lettura con flag `enabled`; versione corrente `1.1.0`; non richiede D1/AI/Vectorize) |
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

## Limiti di hosting e sicurezza

BuffyMind gira su Cloudflare Workers, D1, Workers AI, Vectorize e Cron Triggers senza Durable Objects, KV, R2 o Queues. Sul piano Free di Cloudflare verifica le quote correnti per [Workers](https://developers.cloudflare.com/workers/platform/limits/) (100k req/giorno, 10 ms CPU/run, 5 Cron Triggers/account), [D1](https://developers.cloudflare.com/d1/platform/pricing/) (5M letture/giorno, 100k scritture/giorno, 5 GB), [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) (10k Neurons/giorno condivisi; BGE-M3 costa 1.075 Neurons/1M token) e [Vectorize](https://developers.cloudflare.com/vectorize/platform/pricing/) (5M dimensioni salvate/mese, circa 4.882 vettori a 1024 dimensioni).

Confini di sicurezza:
- `/mcp` richiede HTTPS e `Authorization: Bearer <MCP_TOKEN>` (confronto constant-time su SHA-256). `/identity`, `index_status` e `sync_index` richiedono `MCP_ADMIN_TOKEN` (a meno che `ADMIN_TOOLS_ENABLED="true"` sia impostato).
- I dati in D1 sono salvati in chiaro (nessuna cifratura E2E applicativa). Vectorize memorizza solo gli embedding e metadati minimi (`observationId`, `scope`, `model`, `contentHash`), mai il testo delle osservazioni. I log di observability del Worker sono disattivati di default.
- Non salvare password, API key o secret in memoria.

## Documentazione

La documentazione tecnica e le guide sono in inglese.

| Argomento | Link |
| --- | --- |
| Indice completo | [docs/INDEX.md](docs/INDEX.md) |
| Architettura | [Overview](docs/architecture/overview.md), [Ricerca ibrida](docs/architecture/hybrid-search.md), [Modello dati](docs/architecture/data-model.md) |
| Riferimento | [Configurazione](docs/reference/configuration.md), [Tool MCP](docs/reference/mcp-tools.md), [Formato JSONL](docs/reference/jsonl-format.md) |
| Operativita | [Bootstrap e ciclo di vita](docs/guides/10-bootstrap-instructions.md), [Gestione ricerca ibrida](docs/guides/19-hybrid-search.md), [Import](docs/guides/13-import-memory.md), [Export](docs/guides/14-export-backup.md), [Disaster recovery](docs/guides/16-disaster-recovery.md), [Disinstallazione](docs/guides/18-uninstall.md) |
| Troubleshooting | [docs/troubleshooting/TROUBLESHOOTING.md](docs/troubleshooting/TROUBLESHOOTING.md) |
| Archivio storico PoC | [docs/discovery/INDEX.md](docs/discovery/INDEX.md) |

## Contributi e licenza

Apri una [issue](https://github.com/Niketion/buffymind/issues) o una pull request usando solo dati sintetici. Rilasciato sotto [licenza MIT](LICENSE).
