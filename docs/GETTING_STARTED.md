# Getting Started with BuffyMind

This guide walks you through installing BuffyMind from scratch, even if you have never used Cloudflare, deployed a Worker, or configured an MCP server before.

If you want to connect a second computer to a BuffyMind server you already deployed, skip this guide and follow [Connect a Second Device](guides/second-device.md).

If you prefer to let an AI coding agent assist you with the terminal steps, see [prompts/DEPLOY_NEW_INSTANCE.md](../prompts/DEPLOY_NEW_INSTANCE.md).

## 1. What BuffyMind does and what you need

BuffyMind gives your AI assistant persistent memory across separate conversations. Instead of repeating your preferences, tools, and project decisions in every new chat, the assistant stores durable facts in a private database you control and searches them automatically when needed.

A quick glossary of the terms used in this guide:

- **MCP server (Model Context Protocol server):** A small web service that gives an AI assistant extra tools, such as searching and saving memories.
- **Cloudflare Worker:** A lightweight program hosted in your free Cloudflare account. BuffyMind runs as a Worker so it is always reachable over HTTPS without running a server on your own computer.
- **Cloudflare D1:** A SQLite database hosted in your Cloudflare account. It stores all your memories and powers fast keyword search.
- **Cloudflare Vectorize and Workers AI:** Optional Cloudflare services (enabled by default in this guide) that add semantic search, so the assistant can find relevant memories even when you use different wording.
- **Wrangler:** Cloudflare's official command-line tool for creating databases, deploying Workers, and setting secret tokens.

What you need before starting:

- A computer running Windows, macOS, or Linux.
- A free [Cloudflare](https://dash.cloudflare.com/sign-up) account (you will create one in Step 5).
- A Freebuff account and the Freebuff app (Desktop or CLI).
- A password manager (or another secure private place) to store two secret access tokens.

You do **not** need to install the Cursor editor. Later in this guide, a setup script creates a single text file in your home folder (`~/.cursor/rules/buffymind.mdc`) so Freebuff's built-in importer can read it.

If you prefer a simpler setup without semantic search (keyword search only), see [Optional: Keyword-only deployment](#optional-keyword-only-deployment) at the end of this guide.

---

## 2. Install Git, Node.js, and Freebuff

Install the three local tools required to download BuffyMind, run setup commands, and connect your assistant.

**Where:** Your web browser and operating system installer.

**Required tools:**

1. **Git:** Download and install from <https://git-scm.com/downloads>. On Windows, accept the default installer options.
2. **Node.js (version 22.19.0 or newer; 24 LTS recommended):** Download and install from <https://nodejs.org/>. Installing Node.js automatically installs `npm` and `npx`.
3. **Freebuff:** Install Freebuff Desktop (or CLI) and sign in to your Freebuff account.

**Expected result:** All three installers finish without errors, and you can open Freebuff while signed in.

**If something goes wrong:** If you already had a terminal window open while installing Git or Node.js, close it completely and open a new one in the next step so your system updates its `PATH`.

---

## 3. Open the terminal and verify prerequisites

Confirm that Git, Node.js, and npm are available in your terminal before cloning the repository.

**Where:**
- **Windows:** Open the Start menu, search for **PowerShell**, and open **Windows PowerShell** (or **Windows Terminal**).
- **macOS:** Open **Terminal** from Applications > Utilities (or Spotlight).
- **Linux:** Open your system terminal emulator.

**Commands to run (Windows PowerShell, macOS, and Linux):**

```bash
node -v
npm -v
git --version
```

**Expected result:**
- `node -v` prints `v22.19.0` or higher (for example `v24.x.x`).
- `npm -v` prints a version number (for example `10.x.x` or `11.x.x`).
- `git --version` prints a version number (for example `git version 2.x.x`).

**If the result is different:**
- If a command says "not recognized" or "command not found", close and reopen your terminal. If it still fails, rerun the installer for that tool.
- If `node -v` is older than `v22.19.0`, install Node.js 24 LTS from <https://nodejs.org/> and reopen your terminal.

---

## 4. Clone the repository and open the project folder

Download the BuffyMind source code to your computer and move into the project directory.

**Where:** Your terminal or PowerShell, in a folder where you keep projects (for example your home directory or `Documents`).

**Commands to run:**

```bash
git clone https://github.com/Niketion/buffymind.git
cd buffymind
```

**Expected result:** Git downloads the repository into a new `buffymind` folder, and your terminal prompt now shows that you are inside `buffymind`.

**If the result is different:**
- If `git clone` fails with a network error, check your internet connection or proxy settings and try again.
- If the folder `buffymind` already exists, enter it with `cd buffymind` instead of cloning again.

---

## 5. Create a free Cloudflare account

BuffyMind runs inside your own Cloudflare account so your memory database belongs only to you. All required services (Workers, D1, Workers AI, Vectorize, and Cron Triggers) are available on the Cloudflare Free plan.

**Where:** Your web browser.

**Steps:**

1. Open <https://dash.cloudflare.com/sign-up>, create an account, and verify your email address.
2. Sign in to the Cloudflare dashboard.
3. Confirm that your account is on the **Free** plan and that **Workers & Pages** and **Storage & Databases > D1** appear in the left sidebar.

![Cloudflare dashboard sidebar showing Workers & Pages and Storage & Databases > D1](images/01-cloudflare-dashboard.png)

**Expected result:** You can open the Cloudflare dashboard and see the Workers & Pages and D1 sections.

**If the result is different:** Make sure you clicked the verification link in Cloudflare's confirmation email. Some Cloudflare dashboard sections only appear after email verification.

---

## 6. Install project dependencies

Install the exact packages BuffyMind uses, including the pinned version of Wrangler. Running this step before logging in ensures `npx wrangler` uses the repository's tested version.

**Where:** Your terminal or PowerShell, starting from the `buffymind` folder.

**Commands to run:**

```bash
cd server
npm ci
npx wrangler --version
```

**Expected result:** `npm ci` finishes without errors, and `npx wrangler --version` prints a version starting with `4.` (for example `4.176.0`).

**If the result is different:**
- If `cd server` says the path does not exist, check your current folder with `pwd` (macOS/Linux) or `Get-Location` (PowerShell) and make sure you are inside `buffymind`.
- If `npm ci` fails with a Node version error, verify Step 3 (`node -v` must be `>= 22.19.0`).

---

## 7. Authenticate Wrangler and select your Cloudflare account

Sign Wrangler in to your Cloudflare account so it can create your database, index, and Worker.

**Where:** Your terminal or PowerShell inside `buffymind/server`, plus your web browser when it opens automatically.

**Commands to run:**

```bash
npx wrangler login
npx wrangler whoami
```

When `npx wrangler login` opens your browser, click **Allow** to grant Wrangler access to your Cloudflare account.

![Wrangler authentication in browser and terminal output of wrangler whoami](images/02-wrangler-auth.png)

**Expected result:** `npx wrangler whoami` prints that you are logged in and lists your Cloudflare account name and ID.

**If the result is different:**
- If your browser does not open automatically, copy the URL printed by `npx wrangler login` and open it manually in your browser.
- If you belong to multiple Cloudflare accounts, note which account you want to use; Wrangler will ask you to pick one when creating resources, or you can set `CLOUDFLARE_ACCOUNT_ID` in your shell session.
- Never paste Cloudflare API tokens into files inside the repository.

---

## 8. Create the D1 database

Create the Cloudflare D1 database that will hold your entities, observations, relations, and keyword search index.

**Where:** Your terminal or PowerShell inside `buffymind/server`.

**Command to run:**

```bash
npx wrangler d1 create buffymind-db
```

**Expected result:** Wrangler prints a confirmation message containing a `database_id` value (a UUID such as `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`). Copy that `database_id` value; you will need it in Step 10.

![Terminal output of wrangler d1 create buffymind-db showing the database_id field](images/03-d1-create.png)

**If the result is different:**
- If Wrangler says a database named `buffymind-db` already exists, either pick a different unused name (and use that same name in Steps 10 and 11) or run `npx wrangler d1 list` to inspect existing databases.
- You can verify the database at any time with `npx wrangler d1 list`.

---

## 9. Create the Vectorize index

Create the Cloudflare Vectorize index used for semantic search. BuffyMind uses the `@cf/baai/bge-m3` embedding model, which requires 1024 dimensions and cosine similarity.

If you want a keyword-only setup instead, skip this step and follow [Optional: Keyword-only deployment](#optional-keyword-only-deployment) in Step 10.

**Where:** Your terminal or PowerShell inside `buffymind/server`.

**Command to run:**

```bash
npx wrangler vectorize create buffymind-memory --dimensions=1024 --metric=cosine
```

**Expected result:** Wrangler confirms that the `buffymind-memory` index was created with 1024 dimensions and `cosine` metric.

![Terminal output of wrangler vectorize create buffymind-memory showing 1024 dimensions and cosine metric](images/04-vectorize-create.png)

**If the result is different:**
- If you created the index with the wrong dimensions or metric, delete it with `npx wrangler vectorize delete buffymind-memory` and run the command above again. Vectorize dimensions cannot be changed after creation.
- If your Cloudflare account prompts you to accept the Workers Free plan or Vectorize terms in the dashboard, accept them in the browser and rerun the command.

---

## 10. Create and configure `server/wrangler.jsonc`

Create your local Wrangler configuration file from the template and insert your real D1 `database_id`. This file is listed in `.gitignore` so your account identifiers stay off Git.

**Where:** Your terminal or PowerShell inside `buffymind/server`, then any text editor (Notepad, VS Code, etc.).

**Command to copy the template:**

Windows PowerShell:

```powershell
Copy-Item wrangler.jsonc.example wrangler.jsonc
```

macOS and Linux:

```bash
cp wrangler.jsonc.example wrangler.jsonc
```

Now open `server/wrangler.jsonc` in your editor, find `REPLACE_WITH_YOUR_D1_DATABASE_ID`, and replace it with the UUID from Step 8:

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "buffymind-db",
    "database_id": "<paste-your-real-database-id-here>",
    "migrations_dir": "migrations"
  }
]
```

If you used a custom D1 database name or Vectorize index name in Steps 8 or 9, update `database_name` or `vectorize[0].index_name` to match. Save the file.

**Expected result:** `server/wrangler.jsonc` exists and contains your real `database_id` with valid JSONC syntax (no missing quotes or commas).

**If the result is different:** If Wrangler later reports a JSON syntax error, compare your file against `server/wrangler.jsonc.example` and verify every quote and comma.

---

## 11. Apply database migrations

Create all required database tables, full-text search indexes, and vector synchronization queues in your remote D1 database. BuffyMind includes six migrations (`0001_init.sql` through `0006_entity_type_reindex.sql`).

**Where:** Your terminal or PowerShell inside `buffymind/server`.

**Command to run:**

```bash
npx wrangler d1 migrations apply buffymind-db --remote
```

When Wrangler asks for confirmation to apply the migrations to the remote database, type `y` and press Enter.

**Expected result:** Wrangler lists migrations `0001_init.sql` through `0006_entity_type_reindex.sql` with status `✅` (applied).

Optional verification command to confirm the tables exist:

```bash
npx wrangler d1 execute buffymind-db --remote --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
```

You should see `entities`, `observations`, `relations`, `observations_fts`, `observation_vectors`, `vector_outbox`, `vector_delete_queue`, `vector_tombstones`, and `index_meta`.

**If the result is different:**
- If Wrangler reports an invalid `database_id`, go back to Step 10 and confirm you pasted the exact UUID from `npx wrangler d1 list`.
- If you chose a different database name in Step 8, replace `buffymind-db` in the command with your database name.

---

## 12. Deploy the Worker

Run local checks to confirm everything builds cleanly, then deploy the BuffyMind Worker to your Cloudflare account.

**Where:** Your terminal or PowerShell inside `buffymind/server`.

**Commands to run:**

```bash
npm run typecheck:all
npm test
npm run test:workers
npm run deploy
```

**Expected result:**
- The three local checks pass without errors.
- `npm run deploy` finishes and prints your Worker URL, in the form:

  `https://buffymind.<your-subdomain>.workers.dev`

Save this URL. Your MCP endpoint is that URL with `/mcp` at the end:

`https://buffymind.<your-subdomain>.workers.dev/mcp`

**If the result is different:**
- If `npm run deploy` asks you to register a `workers.dev` subdomain, follow the prompt or register one in Cloudflare Dashboard > Workers & Pages, then rerun `npm run deploy`.
- If `npm run deploy` reports a missing Vectorize index, confirm you completed Step 9 (or removed the `ai`, `vectorize`, and `triggers` blocks for keyword-only mode).

---

## 13. Generate and configure access tokens securely

Protect your BuffyMind Worker with two separate secret tokens:

- **`MCP_TOKEN` (member token):** Used by Freebuff for ordinary memory operations (reading, searching, and saving memories).
- **`MCP_ADMIN_TOKEN` (admin token):** Used only by you from the command line for health checks and index maintenance. Never give this token to an AI assistant.

Generate two different random 32-byte tokens and save both in your password manager immediately. Do not paste them into chat messages, Git commits, or project files.

**Where:** Your terminal or PowerShell inside `buffymind/server`.

**Generate two tokens (run twice, once for each token):**

Windows PowerShell, macOS, and Linux (using Node.js):

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

macOS and Linux alternative (using OpenSSL):

```bash
openssl rand -hex 32
```

**Upload both tokens as Cloudflare Secrets:**

```bash
npx wrangler secret put MCP_TOKEN
npx wrangler secret put MCP_ADMIN_TOKEN
```

Each command prompts you to paste a secret value (the input is hidden as you paste) and press Enter.

Confirm both secrets are stored:

```bash
npx wrangler secret list
```

**Expected result:** `npx wrangler secret list` lists both `MCP_TOKEN` and `MCP_ADMIN_TOKEN` (without showing their values).

**If the result is different:**
- If `wrangler secret put` says the Worker does not exist yet, complete Step 12 (`npm run deploy`) first.
- Make sure you did not accidentally include leading or trailing spaces when pasting a token.

---

## 14. Verify the deployment

Test your live Worker using your admin token to confirm the deployment and authentication are working. Replace `<your-worker-url>` with your URL from Step 12 and `<your-MCP_ADMIN_TOKEN>` with the admin token from Step 13.

**Where:** Your terminal or PowerShell.

**Windows PowerShell:**

```powershell
Invoke-RestMethod -Uri "https://<your-worker-url>/identity" -Headers @{ Authorization = "Bearer <your-MCP_ADMIN_TOKEN>" }
```

**macOS and Linux:**

```bash
curl -H "Authorization: Bearer <your-MCP_ADMIN_TOKEN>" https://<your-worker-url>/identity
```

**Expected result:** The Worker returns HTTP `200` and JSON similar to:

```json
{
  "service": "buffymind",
  "environment": "production",
  "stagingId": null
}
```

(If you test `/identity` with your regular `MCP_TOKEN`, it should return HTTP `404` by design because `/identity` is admin-only.)

**If the result is different:**
- **`401 Unauthorized`:** Check that you used `MCP_ADMIN_TOKEN` with `Bearer ` in front of it and no extra spaces.
- **`404 Not found`:** Check that you used `MCP_ADMIN_TOKEN` (not `MCP_TOKEN`) and that the URL ends with `/identity`.

---

## 15. Register `personal-memory` in Freebuff

Connect Freebuff to your deployed BuffyMind Worker as a remote Custom MCP connector.

**Where:** The Freebuff app.

**Steps:**

1. Open Freebuff and navigate to **Integrations > Custom** (or your MCP servers / connectors settings).
2. Click the button to add a new Custom MCP server.
3. Fill in the connection details:
   - **Name:** `personal-memory` (must match this exact name, lowercase, with a hyphen).
   - **URL:** `https://buffymind.<your-subdomain>.workers.dev/mcp` (your exact Worker URL from Step 12, ending in `/mcp`).
   - **Header:** `Authorization` set to `Bearer <your-MCP_TOKEN>` (use your regular member `MCP_TOKEN` from Step 13, **never** `MCP_ADMIN_TOKEN`).
4. Save and enable the connector. If Freebuff Desktop asks you to approve the connector, approve it.

If your Freebuff client accepts JSON configuration, you can use [freebuff/mcp.example.json](../freebuff/mcp.example.json) as a template and replace the two placeholders.

![Freebuff MCP settings showing Add Custom MCP with name personal-memory, /mcp URL, and Authorization header](images/05-freebuff-add-mcp.png)

**Expected result:** The `personal-memory` connector is saved, enabled, and shows as connected without errors.

**If the result is different:**
- **`404 Not found`:** Confirm the URL ends with `/mcp` (no trailing slash).
- **`401 Unauthorized`:** Re-enter the `Authorization` header as `Bearer <your-MCP_TOKEN>` with a single space after `Bearer` and no extra spaces at the end.

---

## 16. Verify and enable the required MCP tools

Confirm that Freebuff can see BuffyMind's ordinary tools and that they are enabled for use in chats.

**Where:** The Freebuff app, inside the `personal-memory` connector details.

**Steps:**

1. Open the tool list for the `personal-memory` connector.
2. Verify that all 13 ordinary tools are listed and enabled:
   - `get_memory_policy`
   - `search_memory`, `search_nodes`, `open_nodes`, `read_graph`
   - `create_entities`, `add_observations`, `create_relations`
   - `delete_observations`, `delete_relations`, `delete_entities`
   - `export_memory`, `import_memory`
3. Confirm that `index_status` and `sync_index` are **not** listed (they are admin-only and hidden from `MCP_TOKEN`).

![Freebuff personal-memory connector tool list showing get_memory_policy and memory tools enabled](images/06-freebuff-mcp-tools.png)

**Expected result:** All 13 ordinary tools appear and are enabled.

**If the result is different:**
- If `index_status` and `sync_index` appear, you accidentally entered `MCP_ADMIN_TOKEN` instead of `MCP_TOKEN`. Replace the header with `MCP_TOKEN`.
- If no tools appear, check the connector URL and token from Step 15 and refresh the connector.

---

## 17. Run the local bootstrap setup script

Create the small local bootstrap rule file (`~/.cursor/rules/buffymind.mdc`) that tells Freebuff to load BuffyMind's memory policy at the start of every new chat.

You do **not** need Cursor installed. The script creates the `~/.cursor/rules` directory automatically if it does not exist, touches only `buffymind.mdc`, and never modifies other files.

**Where:** Your terminal or PowerShell, back in the repository root folder (`buffymind`, not `buffymind/server`).

**Commands to run:**

```bash
cd ..
node scripts/setup-bootstrap.mjs status
node scripts/setup-bootstrap.mjs apply
```

(`cd ..` moves you from `buffymind/server` back to `buffymind`. If you opened a new terminal, `cd` directly into your `buffymind` folder and run the two `node` commands.)

**Expected result:**
- `status` prints a read-only summary showing `Target state: absent` and `Proposal: create`.
- `apply` prints `Result (create): Created only the dedicated buffymind.mdc rule. Other configurations were not modified.`

**If the result is different:**
- If `status` reports `Target state: managed-current`, the file is already set up and up to date; you can continue to Step 18.
- If `status` reports `conflict` (for example an unrelated `buffymind.mdc` file or a symbolic link already exists), the script safely refuses to overwrite it. Inspect the path printed by the script and move or rename the unrelated file before rerunning `apply`.

---

## 18. Import the Cursor rule manually through Freebuff

Import `buffymind.mdc` once using Freebuff's official Import setup screen. You only need to do this once: future memory policy updates are served automatically by your Worker via `get_memory_policy`.

**Where:** The Freebuff app.

**Steps:**

1. Open Freebuff **Settings > Import setup**.
2. If you see **Setup imported**, click **Import again** to open the scan checklist.
3. Click **Scan again** (or **Scan this computer**).
4. Under **Cursor**, locate and select **buffymind.mdc** (listed under **Instructions**).
5. Click **Import** once.

![Freebuff Settings > Import setup showing Scan again and Cursor > buffymind.mdc selected for import](images/07-freebuff-import-setup.png)

**Expected result:** Freebuff imports `buffymind.mdc` and confirms that the setup was imported.

**If the result is different:**
- If Freebuff reports **already imported** or **conflict · existing setup kept**, keep the existing import and continue to Step 19. Do not rename `buffymind.mdc` or create a duplicate rule to bypass the conflict.
- If `buffymind.mdc` does not appear under Cursor, verify Step 17 (`node scripts/setup-bootstrap.mjs status` should show `Target state: managed-current`), then click **Scan again**. If a future Freebuff version no longer imports Cursor rules, see [Troubleshooting](troubleshooting/TROUBLESHOOTING.md).

---

## 19. Start a new conversation and verify automatic memory behavior

Check that a brand-new conversation automatically loads BuffyMind's memory policy without you mentioning BuffyMind or memory.

**Where:** The Freebuff app.

**Steps:**

1. Start a completely new chat in Freebuff.
2. Send a simple greeting or question without mentioning BuffyMind or memory (for example: `Hi, can you help me plan a small web project?`).
3. Watch the tool activity in the chat.

**Expected result:** At the start of the conversation, the assistant calls `get_memory_policy` once on `personal-memory` and receives a valid response with `enabled: true`.

**If the result is different:**
- Remember that AI assistants follow instructions probabilistically, not deterministically. Try opening one more new chat to confirm.
- If `get_memory_policy` is never called, verify that `personal-memory` is enabled (Step 15), `get_memory_policy` is enabled in its tool list (Step 16), and `buffymind.mdc` was imported (Step 18).
- If you previously used an older version of BuffyMind on this Freebuff account, legacy account instructions may interfere; see [Bootstrap and Lifecycle](guides/bootstrap-and-lifecycle.md#legacy-migration-existing-installations-only).

---

## 20. Test memory persistence and recall with a synthetic example

Confirm that BuffyMind can save a fact in one conversation and recall it automatically in a separate conversation. Use a harmless synthetic example, never real passwords or sensitive data.

**Where:** The Freebuff app.

**Steps:**

1. In a new chat (Chat 1), send a message containing a durable preference:

   `For my demo project "Atlas", I prefer PostgreSQL and short, direct answers.`

2. Wait for the assistant to reply. Confirm it calls `create_entities` or `add_observations` on `personal-memory` to store the preference.
3. Open a second, completely new chat (Chat 2) and ask without mentioning PostgreSQL:

   `Which database should I use for my Atlas demo project?`

4. Wait for the assistant to reply.

**Expected result:** In Chat 2, the assistant calls `search_memory` on `personal-memory` and answers that you prefer PostgreSQL for Atlas (and keeps the answer short).

Note on timing: keyword search finds new memories immediately. Pure semantic search via Vectorize typically takes 90 to 180 seconds to reflect newly added memories; hybrid search uses keyword hits immediately in the meantime.

**If the result is different:**
- Check that Chat 1 actually wrote to `personal-memory` (you can ask the assistant: "What is stored in personal-memory about Atlas?").
- If you want to delete the synthetic test entry afterward, ask the assistant to forget the "Atlas" demo entity.

---

## Optional: Keyword-only deployment

If you do not want to use Workers AI or Vectorize (for example, to keep your Cloudflare setup minimal or avoid using a Cron Trigger slot), BuffyMind works with D1 full-text keyword search alone:

1. Skip Step 9 (`npx wrangler vectorize create ...`).
2. In Step 10, open `server/wrangler.jsonc` and delete the `"triggers"`, `"ai"`, and `"vectorize"` blocks.
3. Follow all remaining steps normally. Hybrid search requests automatically fall back to D1 FTS5 keyword search.

You can enable hybrid search later at any time without losing stored memories; see [Hybrid Search Operations](guides/hybrid-search-operations.md).

## Optional: Account skill

The imported Cursor bootstrap rule from Steps 17 and 18 is the primary integration. You can optionally install the `personal-memory` account skill as a secondary pointer; see [Bootstrap and Lifecycle](guides/bootstrap-and-lifecycle.md#optional-personal-memory-account-skill).

## Next steps

- Learn how BuffyMind works day to day and how to use the CLI: [Daily Use](guides/daily-use.md)
- Connect a second computer to this same server: [Connect a Second Device](guides/second-device.md)
- Back up your memory or import existing JSONL data: [Import and Export](guides/import-and-export.md)
- Browse all guides and technical references: [Documentation Index](INDEX.md)
