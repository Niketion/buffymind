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
        <p>La skill e le Account Instructions di Freebuff guidano il modello a cercare fatti pertinenti e salvarne di nuovi.</p>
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
  </tbody>
</table>

## Architettura

```mermaid
flowchart LR
    Devices["Portatile e desktop"] --> Freebuff["Freebuff"]
    Freebuff --> MCP["MCP remoto · HTTPS + Bearer"]
    MCP --> Worker["Cloudflare Worker · /mcp"]
    Worker --> D1[("Cloudflare D1")]
    classDef service fill:#24583d,stroke:#74ae5a,color:#fff
    class Worker,D1 service
```

Freebuff usa un endpoint stateless MCP Streamable HTTP. Il Worker in TypeScript verifica il token Bearer prima di inoltrare la richiesta al gestore MCP, che legge o scrive su D1 tramite il binding `DB`. Il [riferimento sull’architettura](docs/architecture/overview.md) descrive il trasporto e la gestione delle richieste.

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
cp wrangler.jsonc.example wrangler.jsonc
```

In PowerShell usa `Copy-Item wrangler.jsonc.example wrangler.jsonc`. Incolla l’ID restituito da Wrangler in `d1_databases[0].database_id`. Se hai già un’istanza in questo account Cloudflare, scegli nomi liberi per il nuovo Worker e il database D1. Usa il nome D1 scelto nel comando di creazione, nella configurazione e nella migrazione. Vedi la [guida alla configurazione di D1](docs/guides/04-d1-database.md).

```bash
npx wrangler d1 migrations apply buffymind-db --remote
npm run typecheck
npm run deploy
npx wrangler secret put MCP_TOKEN
```

Usa un token casuale di almeno 32 byte e conservalo nel gestore di password. Completa l’[integrazione Freebuff](#integrazione-freebuff) aggiungendo `/mcp` all’URL del Worker appena distribuito.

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
| Cercare e consultare | `search_nodes`, `open_nodes`, `read_graph` |
| Aggiungere fatti e relazioni | `create_entities`, `add_observations`, `create_relations` |
| Dimenticare informazioni | `delete_observations`, `delete_relations`, `delete_entities` |
| Trasferire e salvare copie | `export_memory`, `import_memory` |

Consulta il [riferimento degli strumenti](docs/reference/mcp-tools.md) per schemi di input, valori predefiniti e risultati.

## Hosting e costi

BuffyMind usa Workers e D1 nel tuo account Cloudflare, senza Durable Objects, KV, R2 o Queues. La compatibilità con il Free Tier è soggetta alle quote e alle condizioni del servizio Cloudflare.

| Servizio | Quote del piano gratuito |
| --- | --- |
| [Workers](https://developers.cloudflare.com/workers/platform/limits/) | 100.000 richieste al giorno e 10 ms di CPU per invocazione. |
| [D1](https://developers.cloudflare.com/d1/platform/pricing/) | 5 milioni di righe lette e 100.000 righe scritte al giorno, con 5 GB di spazio totale. |

## Sicurezza e privacy

- L’endpoint MCP richiede HTTPS e `Authorization: Bearer <MCP_TOKEN>`. Conserva il token in Cloudflare Secrets e nel gestore di password. Il Worker restituisce `401` se l’autenticazione fallisce o il segreto manca.
- Il self-hosting non implica crittografia end-to-end. Il Worker elabora la memoria in formato leggibile e la salva in D1 senza crittografia a livello applicativo.
- La policy chiede all’assistente di trattare il testo salvato come dati e di saltare credenziali e dettagli temporanei. Mantieni private le esportazioni ed [esegui un backup dell’ambito](docs/guides/14-export-backup.md) prima di un’importazione distruttiva.

## Integrazione Freebuff

BuffyMind è un progetto open source indipendente e non è un prodotto ufficiale Freebuff.

> [!WARNING]
> **L’endpoint `PUT` delle Account Instructions è sperimentale.** BuffyMind ne ha verificato il funzionamento al momento del test. Freebuff non lo documenta come API pubblica ufficialmente supportata e l’endpoint può cambiare senza preavviso. Prima di inviare un `PUT`, salva una copia delle istruzioni attuali e verifica di essere nell’account Freebuff corretto. [Report di verifica](docs/discovery/freebuff-memory-poc/ACCOUNT_INSTRUCTIONS_VALIDATION.md)

1. Registra e attiva il [Custom MCP](docs/guides/08-freebuff-custom-mcp.md) remoto con il nome `personal-memory`, l’URL `/mcp` del tuo Worker e il token Bearer. Se serve, parti dalla [configurazione di esempio](freebuff/mcp.example.json).
2. Abilita la [skill personal-memory](docs/guides/09-personal-memory-skill.md) usando il [file nel repository](freebuff/skills/personal-memory/SKILL.md).
3. Applica le [Account Instructions](docs/guides/10-account-instructions.md) usando la [policy inclusa](freebuff/account-instructions.md). Aggiorna l’host del Worker e conserva le istruzioni già presenti nell’account. La skill e la policy incluse sono in italiano.

## Documentazione

| Per… | Consulta |
| --- | --- |
| Installare o collegare BuffyMind | [Indice delle guide](docs/INDEX.md#step-by-step-guides) |
| Capire come funziona il server | [Architettura](docs/architecture/overview.md) · [Modello dati](docs/architecture/data-model.md) |
| Configurare o integrare un client | [Configurazione](docs/reference/configuration.md) · [Strumenti MCP](docs/reference/mcp-tools.md) |
| Trasferire o ripristinare la memoria | [Formato JSONL](docs/reference/jsonl-format.md) · [Importazione](docs/guides/13-import-memory.md) · [Esportazione](docs/guides/14-export-backup.md) · [Ripristino](docs/guides/16-disaster-recovery.md) |
| Diagnosticare un problema | [Risoluzione dei problemi](docs/troubleshooting/TROUBLESHOOTING.md) |

<details>
<summary>Ricerca storica e proof of concept</summary>

I [report storici](docs/discovery/INDEX.md) descrivono il primo prototipo locale e la ricerca sull’integrazione Freebuff. Per la versione distribuita parti dalle guide correnti qui sopra.

</details>

## Roadmap

The [historical architecture notes](docs/discovery/freebuff-memory-poc/FUTURE_ARCHITECTURE.md) outline three ideas for future discussion.

- **Hybrid search** combining keyword and vector search to recall facts expressed in different words.
- **Scheduled backups** for regular snapshots and verified restores.
- **Memory management dashboard** for browsing, editing, deleting and exporting saved facts.

## Contributi e licenza

Apri una [issue](https://github.com/Niketion/buffymind/issues) per segnalare un problema o proporre una modifica, oppure invia una pull request. Usa esempi sintetici nelle segnalazioni e nei contributi.

BuffyMind è distribuito con [licenza MIT](LICENSE).
