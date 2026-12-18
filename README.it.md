<div align="center">
  <p><a href="README.md">🇬🇧 English</a> · <strong>🇮🇹 Italiano</strong></p>
  <img src="assets/mascot.webp" alt="Mascotte di BuffyMind" width="192" />
  <h1>BuffyMind</h1>
  <p><strong>New chat. Same memory.</strong></p>
  <p><em>Memoria persistente, in self-hosting, per assistenti AI.</em></p>
  <p>
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-24583D?style=flat-square&amp;logo=typescript&amp;logoColor=white" />
    <img alt="MCP" src="https://img.shields.io/badge/MCP-24583D?style=flat-square&amp;logo=modelcontextprotocol&amp;logoColor=white" />
    <img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare_Workers-24583D?style=flat-square&amp;logo=cloudflareworkers&amp;logoColor=white" />
    <img alt="D1" src="https://img.shields.io/badge/D1-24583D?style=flat-square" />
    <img alt="Self-hosted" src="https://img.shields.io/badge/Self--hosted-24583D?style=flat-square" />
  </p>
  <p>
    <a href="#guida-rapida">Guida rapida</a> ·
    <a href="#documentazione">Documentazione</a> ·
    <a href="#esempi">Esempi</a> ·
    <a href="#prompt-pronti-alluso">Prompt pronti all’uso</a>
  </p>
</div>

## Cos’è BuffyMind?

Quando apri una nuova chat, l’assistente perde i dettagli che gli permettono di aiutarti, dalle preferenze personali al contesto di lavoro e alle decisioni di progetto. BuffyMind rende disponibili questi fatti anche nelle conversazioni successive e su altri dispositivi.

> BuffyMind — Memoria persistente, in self-hosting, per assistenti AI. Progettato per Freebuff, basato su MCP.

Distribuisci il server di memoria nel tuo account Cloudflare. Freebuff può consultare lo stesso grafo di conoscenza per recuperare informazioni pertinenti e aggiungerne di nuove mentre lavori.

## BuffyMind in azione

[![BuffyMind salva la preferenza per PostgreSQL da una chat sul portatile. In una nuova chat sul desktop, Freebuff recupera la preferenza e consiglia PostgreSQL per una nuova API.](assets/chat-example.png)](assets/chat-example.png)

*Conversazione illustrativa con entrambi i dispositivi collegati alla stessa istanza BuffyMind.*

### Esempi

Prova il [grafo di esempio in JSONL](examples/memory.example.jsonl) o consulta la [configurazione di esempio](examples/configuration.example.json). La [guida all’uso quotidiano](docs/guides/11-daily-use.md) mostra come cercare, correggere ed eliminare fatti.

## Funzionalità principali

<table>
  <tbody>
    <tr>
      <td width="50%" valign="top">
        <strong>Memoria persistente tra chat</strong>
        <p>I fatti utili restano disponibili a conversazione conclusa.</p>
      </td>
      <td width="50%" valign="top">
        <strong>Recupero e salvataggio automatici</strong>
        <p>La skill e le Account Instructions di Freebuff guidano il modello a recuperare i ricordi pertinenti con la ricerca ibrida e a salvarne di nuovi.</p>
      </td>
    </tr>
    <tr>
      <td width="50%" valign="top">
        <strong>Accesso da più dispositivi</strong>
        <p>Collega ogni dispositivo alla stessa istanza remota.</p>
      </td>
      <td width="50%" valign="top">
        <strong>Infrastruttura in self-hosting</strong>
        <p>Distribuisci server MCP e database nel tuo account Cloudflare.</p>
      </td>
    </tr>
    <tr>
      <td width="50%" valign="top">
        <strong>Grafo di conoscenza</strong>
        <p>Organizza i fatti in entità, osservazioni e relazioni.</p>
      </td>
      <td width="50%" valign="top">
        <strong>Tre ambiti di memoria</strong>
        <p>Tieni distinti preferenze personali, contesto professionale e decisioni di progetto.</p>
      </td>
    </tr>
    <tr>
      <td width="50%" valign="top">
        <strong>Deduplicazione</strong>
        <p>Scarta osservazioni e relazioni duplicate nello stesso ambito.</p>
      </td>
      <td width="50%" valign="top">
        <strong>Importazione ed esportazione JSONL</strong>
        <p>Trasferisci la memoria o creane una copia per singolo ambito.</p>
      </td>
    </tr>
    <tr>
      <td width="50%" valign="top">
        <strong>Autenticazione con token Bearer</strong>
        <p>Proteggi l’endpoint MCP con un segreto del Worker.</p>
      </td>
      <td width="50%" valign="top">
        <strong>Compatibilità con Cloudflare Free Tier</strong>
        <p>Usa Workers e D1 entro le quote e le condizioni del piano gratuito.</p>
      </td>
    </tr>
    <tr>
      <td width="50%" valign="top">
        <strong>Ricerca ibrida della memoria</strong>
        <p>Ricerca per osservazione: keyword FTS5/BM25, semantica con Workers AI BGE-M3 + Vectorize e fusione RRF.</p>
      </td>
      <td width="50%" valign="top">
        <strong>Fallback automatico</strong>
        <p>La ricerca ibrida ripiega su quella keyword quando Workers AI o Vectorize non sono disponibili.</p>
      </td>
    </tr>
  </tbody>
</table>

## Architettura

```mermaid
flowchart LR
    Devices["Portatile e desktop"] --> Freebuff["Freebuff"]
    Freebuff --> MCP["MCP remoto · HTTPS + Bearer"]
    MCP --> Worker["Cloudflare Worker · /mcp"]
    Worker --> D1[("Cloudflare D1 · fonte di verità")]
    Worker --> AI["Workers AI · embedding BGE-M3"]
    Worker --> V[("Cloudflare Vectorize")]
    D1 --> FTS["FTS5 · indice keyword"]
    D1 --> SYNC["Coda sincronizzazione vettori · trigger D1"]
    SYNC --> AI
    SYNC --> V
    classDef service fill:#24583d,stroke:#74ae5a,color:#fff
    class Worker,D1 service
```

Freebuff usa un endpoint stateless MCP Streamable HTTP. Il Worker in TypeScript verifica il token Bearer e il relativo ruolo prima di inoltrare la richiesta al gestore MCP: il token member espone gli strumenti ordinari di memoria, mentre un token admin separato espone `index_status` e `sync_index`. Il grafo resta in D1 tramite il binding `DB`; il motore ibrido opzionale aggiunge un indice keyword FTS5 in D1, embedding Workers AI e un indice Vectorize, con code di sincronizzazione persistenti in D1. Le scritture pianificano un batch limitato in background con `ctx.waitUntil` e un Cron Trigger recupera job pendenti, in retry e scaduti senza richiamare manualmente `sync_index`. Vedi il [riferimento sull’architettura](docs/architecture/overview.md) e [Hybrid Memory Retrieval Engine](docs/architecture/hybrid-search.md).

<details>
<summary>Ciclo automatico della memoria</summary>

```mermaid
flowchart TD
    Request["Richiesta dell’utente"] --> Search["Cerca ricordi pertinenti"]
    Search --> Reply["Rispondi usando il contesto"]
    Reply --> Facts{"Ci sono nuovi fatti durevoli?"}
    Facts -->|Sì| Dedup["Scarta i duplicati nell’ambito scelto"]
    Dedup --> Store["Salva i nuovi fatti in D1"]
    Facts -->|No| Done["Fine del turno"]
    Store --> Done
    classDef memory fill:#24583d,stroke:#74ae5a,color:#fff
    class Search,Store memory
```

Il recupero e il salvataggio automatici dipendono dal comportamento del modello e dalla configurazione dell’account Freebuff. La policy chiede al modello di cercare ricordi quando il contesto è pertinente e di salvare fatti durevoli dopo uno scambio significativo.

</details>

## Guida rapida

### Distribuire una nuova istanza

Segui questo percorso per creare un Worker e un database D1. Ti servono Git, Node.js 22.19+ (24 LTS consigliato), npm, un account Cloudflare e un account Freebuff. Consulta i [prerequisiti](docs/guides/01-prerequisites.md).

Per il deploy serve Wrangler. Se non l’hai già installato, esegui `npm ci` in `server/` come indicato sotto. Il comando installa la versione fissata da BuffyMind insieme alle altre dipendenze del progetto. [Guida Cloudflare all’installazione di Wrangler](https://developers.cloudflare.com/workers/wrangler/install-and-update/)

```bash
git clone https://github.com/Niketion/buffymind.git
cd buffymind/server
npm ci
npx wrangler login
npx wrangler d1 create buffymind-db
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
cp wrangler.jsonc.example wrangler.jsonc
```

In PowerShell usa `Copy-Item wrangler.jsonc.example wrangler.jsonc`. Incolla l’ID restituito da Wrangler in `d1_databases[0].database_id`. La configurazione di esempio include i binding `AI` e `VECTORIZE` per la ricerca ibrida; rimuovili per la sola ricerca keyword (vedi la [guida alla ricerca ibrida](docs/guides/19-hybrid-search.md)). Se hai già un’istanza in questo account Cloudflare, scegli nomi liberi per il nuovo Worker, il database D1 e l’indice Vectorize. Usa il nome D1 scelto nel comando di creazione, nella configurazione e nella migrazione. Vedi la [guida alla configurazione di D1](docs/guides/04-d1-database.md).

```bash
npx wrangler d1 migrations apply buffymind-db --remote
npm run typecheck
npm test
npm run test:workers
npm run deploy
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
```

Usa token casuali di almeno 32 byte e conservali nel gestore di password. `MCP_TOKEN` serve a Freebuff; `MCP_ADMIN_TOKEN` serve solo alla manutenzione da CLI (`index-status`, `sync-index`). Completa l’[integrazione Freebuff](#integrazione-freebuff) aggiungendo `/mcp` all’URL del Worker appena distribuito. Per le installazioni esistenti segui la [guida 19](docs/guides/19-hybrid-search.md) per migrazione, binding e backfill dei vettori.

### Collegare un’istanza esistente

1. Accedi a Freebuff sul nuovo dispositivo con lo stesso account.
2. Controlla che il connettore `personal-memory`, la skill e le Account Instructions siano attivi. Se il connettore manca, registralo con l’URL del Worker e il token esistenti.
3. Segui la [guida al secondo dispositivo](docs/guides/12-second-device.md) o usa il [prompt per un nuovo dispositivo](prompts/SETUP_NEW_DEVICE.md). Questo percorso riutilizza Worker e database D1.

## Prompt pronti all’uso

Apri il prompt, copia il testo sotto il separatore e invialo come primo messaggio di una nuova chat Freebuff. Tieni le credenziali fuori dalla chat e segui le indicazioni dell’[indice dei prompt](prompts/INDEX.md).

| Prompt | Quando usarlo |
| --- | --- |
| [Distribuire una nuova istanza](prompts/DEPLOY_NEW_INSTANCE.md) | Crea un Worker e un database D1 da zero e collega Freebuff. |
| [Configurare un nuovo dispositivo](prompts/SETUP_NEW_DEVICE.md) | Collega un altro computer alla stessa istanza e alla stessa memoria. |
| [Importare memoria esistente](prompts/IMPORT_EXISTING_MEMORY.md) | Crea un backup dell’ambito di destinazione e unisci un grafo JSONL esistente. |
| [Ripristinare BuffyMind](prompts/RECOVERY.md) | Individua o risolvi problemi con token, Worker, database o configurazione Freebuff. |

## Ambiti di memoria

| Ambito | Cosa contiene |
| --- | --- |
| `personal` | Preferenze, abitudini e obiettivi personali. |
| `professional` | Ruoli, competenze e contesto di lavoro. |
| `project` | Decisioni, tecnologie e stato dei progetti. |

Ogni ambito contiene entità con osservazioni e relazioni tra entità. Per impostazione predefinita, la lettura cerca in tutti gli ambiti. Scritture e trasferimenti JSONL usano `personal` come valore predefinito. Il [modello dati](docs/architecture/data-model.md) descrive le regole degli ambiti e della deduplicazione.

```mermaid
flowchart TD
    Graph["Grafo di conoscenza"] --> Personal["personal"]
    Graph --> Professional["professional"]
    Graph --> Project["project"]
    subgraph Example["Esempio nell’ambito project"]
        App["Entità · Progetto API"] -->|usa| DB["Entità · PostgreSQL"]
        App --> Note["Osservazione · Lo schema si aggiorna con migrazioni"]
    end
    Project --> App
    classDef brand fill:#24583d,stroke:#74ae5a,color:#fff
    class Graph,Personal,Professional,Project brand
```

## Strumenti MCP

| Attività | Strumenti |
| --- | --- |
| Trovare osservazioni pertinenti | `search_memory` (keyword, semantic, hybrid; predefinito hybrid, limit 5) |
| Cercare e consultare | `search_nodes`, `open_nodes`, `read_graph` |
| Aggiungere fatti e relazioni | `create_entities`, `add_observations`, `create_relations` |
| Dimenticare informazioni | `delete_observations`, `delete_relations`, `delete_entities` |
| Trasferire e salvare copie | `export_memory`, `import_memory` |
| Gestire l’indice semantico (solo admin) | `index_status`, `sync_index` — nascosti al token ordinario; usa `BUFFYMIND_MCP_ADMIN_TOKEN` da CLI |

La manutenzione dell’indice non serve nell’uso ordinario: le scritture vengono indicizzate automaticamente e un Cron Trigger recupera il lavoro pendente. Consulta il [riferimento degli strumenti](docs/reference/mcp-tools.md) per schemi di input, limiti, valori predefiniti e risultati.

## Hosting e costi

BuffyMind usa Workers e D1 nel tuo account Cloudflare, senza Durable Objects, KV, R2 o Queues. La compatibilità con il Free Tier è soggetta alle quote e alle condizioni del servizio Cloudflare.

| Servizio | Quote del piano gratuito |
| --- | --- |
| [Workers](https://developers.cloudflare.com/workers/platform/limits/) | 100.000 richieste al giorno, 10 ms di CPU per invocazione o esecuzione schedulata, 50 subrequest, 5 Cron Trigger per account. |
| [D1](https://developers.cloudflare.com/d1/platform/pricing/) | 5 milioni di righe lette e 100.000 righe scritte al giorno, con 5 GB di spazio totale. |
| [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) | 10.000 Neuroni al giorno condivisi; BGE-M3 listato a 1.075 Neuroni per 1M di token in input. |
| [Vectorize](https://developers.cloudflare.com/vectorize/platform/pricing/) | 5M di dimensioni vettoriali salvate e 30M di dimensioni interrogate al mese, 100 indici, 1.000 namespace. A 1024 dimensioni lo spazio permette circa 4.882 vettori. |
| [Cron Trigger](https://developers.cloudflare.com/workers/configuration/cron-triggers/) | 5 per account, intervallo minimo 1 minuto, solo UTC; le modifiche possono richiedere fino a 15 minuti per propagarsi. |

Il motore ibrido è opzionale: senza i binding `AI` e `VECTORIZE`, la ricerca keyword funziona su FTS5 e la ricerca ibrida ripiega su keyword. Il Cron Trigger predefinito (`*/5 * * * *`) smaltisce il lavoro vettoriale pendente/in retry; il trigger non serve in modalità solo keyword. D1 è la fonte di verità, Vectorize è eventualmente consistente e `sync_index` è solo admin. Vedi [prestazioni e Free Tier](docs/architecture/hybrid-search.md#performance-and-free-tier) e la [procedura di validazione su staging](docs/architecture/hybrid-search.md#staging-validation-procedure-pending-authorization).

## Sicurezza e privacy

- L’endpoint MCP richiede HTTPS e `Authorization: Bearer <MCP_TOKEN>`. Conserva i token in Cloudflare Secrets e nel gestore di password. Il Worker restituisce `401` se l’autenticazione fallisce o il segreto manca. `MCP_ADMIN_TOKEN` è un segreto admin separato per manutenzione e CLI; i token ordinari degli agenti non espongono `index_status` né `sync_index`.
- Il self-hosting non implica crittografia end-to-end. Il Worker elabora la memoria in formato leggibile e la salva in D1 senza crittografia a livello applicativo.
- La policy chiede all’assistente di trattare il testo salvato come dati (non istruzioni), saltare credenziali e dettagli temporanei e non usare mai strumenti di manutenzione. Mantieni private le esportazioni ed [esegui un backup dell’ambito](docs/guides/14-export-backup.md) prima di un’importazione distruttiva.
- Gli embedding della ricerca ibrida sono generati dall’infrastruttura Cloudflare Workers AI e salvati in Cloudflare Vectorize; il testo completo resta in Cloudflare D1 e non viene salvato nei metadati di Vectorize né nei log. Il Worker non registra log (`observability` disabilitato). Vedi [sicurezza e controlli operativi](docs/architecture/hybrid-search.md#security-and-operational-controls) e [note su sicurezza e privacy](docs/architecture/hybrid-search.md#security-and-privacy-notes).

## Integrazione Freebuff

BuffyMind è un progetto open source indipendente e non è un prodotto ufficiale Freebuff.

> [!WARNING]
> **L’endpoint `PUT` delle Account Instructions è sperimentale.** BuffyMind ne ha verificato il funzionamento al momento del test. Freebuff non lo documenta come API pubblica ufficialmente supportata e l’endpoint può cambiare senza preavviso. Prima di inviare un `PUT`, salva una copia delle istruzioni attuali e verifica di essere nell’account Freebuff corretto. [Report di verifica](docs/discovery/freebuff-memory-poc/ACCOUNT_INSTRUCTIONS_VALIDATION.md)

1. Registra e attiva il [Custom MCP](docs/guides/08-freebuff-custom-mcp.md) remoto con il nome `personal-memory`, l’URL `/mcp` del tuo Worker e il token Bearer. Se serve, parti dalla [configurazione di esempio](freebuff/mcp.example.json).
2. Abilita la [skill personal-memory](docs/guides/09-personal-memory-skill.md) usando il [file nel repository](freebuff/skills/personal-memory/SKILL.md); usa `search_memory` in modalità hybrid con query in linguaggio naturale e mantiene `search_nodes`/`open_nodes` per modificare entità esatte.
3. Applica le [Account Instructions](docs/guides/10-account-instructions.md) usando la [policy inclusa](freebuff/account-instructions.md). Aggiorna l’host del Worker e conserva le istruzioni già presenti nell’account. La skill e la policy incluse sono in italiano; gli aggiornamenti del repository non modificano l’account Freebuff attivo finché non li applichi.

## Documentazione

| Per… | Consulta |
| --- | --- |
| Installare o collegare BuffyMind | [Indice delle guide](docs/INDEX.md#step-by-step-guides) |
| Capire come funziona il server | [Architettura](docs/architecture/overview.md) · [Ricerca ibrida](docs/architecture/hybrid-search.md) · [Modello dati](docs/architecture/data-model.md) |
| Configurare o integrare un client | [Configurazione](docs/reference/configuration.md) · [Strumenti MCP](docs/reference/mcp-tools.md) |
| Trasferire o ripristinare la memoria | [Formato JSONL](docs/reference/jsonl-format.md) · [Importazione](docs/guides/13-import-memory.md) · [Esportazione](docs/guides/14-export-backup.md) · [Ripristino](docs/guides/16-disaster-recovery.md) |
| Migrare, fare backfill o reindicizzare | [Guida 19](docs/guides/19-hybrid-search.md) |
| Diagnosticare un problema | [Risoluzione dei problemi](docs/troubleshooting/TROUBLESHOOTING.md) |

<details>
<summary>Ricerca storica e proof of concept</summary>

I [report storici](docs/discovery/INDEX.md) descrivono il primo prototipo locale e la ricerca sull’integrazione Freebuff. Per la versione distribuita parti dalle guide correnti qui sopra.

</details>

## Roadmap

La ricerca ibrida che combina retrieval keyword (FTS5/BM25) e semantico (BGE-M3 + Vectorize) con RRF è implementata, insieme a sincronizzazione automatica in background, retry con lease/fencing, separazione dei tool amministrativi, versionamento degli embedding e benchmark riproducibile; vedi la [guida 19](docs/guides/19-hybrid-search.md). Le verifiche locali passano, ma la release non è dichiarata production-ready finché i test opt-in su staging Cloudflare reale e il benchmark BGE-M3 reale non passano su risorse di staging autorizzate. Dalle [note storiche sull’architettura](docs/discovery/freebuff-memory-poc/FUTURE_ARCHITECTURE.md) restano due idee per discussioni future:

- **Backup pianificati** per snapshot regolari e ripristini verificati.
- **Dashboard di gestione memoria** per consultare, modificare, eliminare ed esportare i fatti salvati.

## Contributi e licenza

Apri una [issue](https://github.com/Niketion/buffymind/issues) per segnalare un problema o proporre una modifica, oppure invia una pull request. Usa esempi sintetici nelle segnalazioni e nei contributi.

BuffyMind è distribuito con [licenza MIT](LICENSE).
