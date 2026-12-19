#!/usr/bin/env node
// BuffyMind Cursor rule bootstrap setup helper.
// Read-only discovery by default. `apply` creates only ~/.cursor/rules/buffymind.mdc.
// `remove` deletes only that dedicated BuffyMind-managed file. It never calls
// Freebuff APIs, never edits other Cursor rules, and never stores secrets.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..");
const TEMPLATE_FILE = path.join(REPO_ROOT, "freebuff", "buffymind.mdc");
const RULE_FILENAME = "buffymind.mdc";
const START_MARKER = "<!-- buffymind:bootstrap:start -->";
const END_MARKER = "<!-- buffymind:bootstrap:end -->";
const FRONTMATTER = /^---\r?\n[\s\S]*?\balwaysApply:\s*true\s*[\s\S]*?\r?\n---\r?\n/;

const USAGE = `Usage:
  node scripts/setup-bootstrap.mjs [status] [--home <dir>] [--json]
  node scripts/setup-bootstrap.mjs apply    [--home <dir>] [--json]
  node scripts/setup-bootstrap.mjs remove   [--home <dir>] [--json]

Commands:
  status   Read-only check of the Cursor rules directory and existing BuffyMind configuration (default).
  apply    Create only ~/.cursor/rules/buffymind.mdc (idempotent; never overwrites other files).
  remove   Remove only the dedicated BuffyMind Cursor rule file.

Options:
  --home <dir>   Home directory containing .cursor/rules (default: OS home).
  --json         Print machine-readable JSON.

Official Freebuff workflow (manual, one time):
  Settings -> Import setup -> (Import again if shown) -> Scan again -> Cursor -> buffymind.mdc (Instructions) -> Import once.
  Never call Freebuff APIs directly. Do not rename or recreate the file to bypass an import conflict.
  Policy updates are served by get_memory_policy on the personal-memory MCP connector and do not require reimporting.

If a future Freebuff version no longer lists buffymind.mdc in Import setup, stop and check the repository
troubleshooting guide. The supported fallback is a project-level AGENTS.md or CLAUDE.md, not a renamed rule.`;

function fail(message) {
  console.error("Error: " + message);
  process.exit(1);
}

function normalize(text) {
  return text.replace(/\r\n/g, "\n");
}

function hasManagedMarkers(content) {
  const start = content.indexOf(START_MARKER);
  const end = content.indexOf(END_MARKER);
  return start !== -1 && end !== -1 && end > start;
}

function readTemplate() {
  if (!fs.existsSync(TEMPLATE_FILE)) fail("Bootstrap template not found: " + TEMPLATE_FILE);
  const content = normalize(fs.readFileSync(TEMPLATE_FILE, "utf8").trimEnd() + "\n");
  if (!hasManagedMarkers(content)) {
    fail("Bootstrap template must contain " + START_MARKER + " and " + END_MARKER + ".");
  }
  if (!FRONTMATTER.test(content)) {
    fail("Bootstrap template must start with Cursor frontmatter containing alwaysApply: true.");
  }
  return content;
}

const TEMPLATE = readTemplate();

const argv = process.argv.slice(2);
let command = "status";
let homeDir = os.homedir();
let json = false;

for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (arg === "--help" || arg === "-h") {
    console.log(USAGE);
    process.exit(0);
  }
  if (arg === "--json") {
    json = true;
    continue;
  }
  if (arg === "status" || arg === "apply" || arg === "remove") {
    command = arg;
    continue;
  }
  if (arg === "--home") {
    const value = argv[++i];
    if (!value || value.startsWith("--")) fail("Missing value for --home");
    homeDir = path.resolve(value);
    continue;
  }
  fail("Unknown argument: " + arg);
}

function statType(filePath) {
  try {
    return fs.statSync(filePath);
  } catch (error) {
    if (error && error.code === "ENOENT") return null;
    throw error;
  }
}

function readText(filePath) {
  try {
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
}

function readRulesDirectory(rulesDir) {
  const stat = statType(rulesDir);
  if (!stat) {
    return { exists: false, isDirectory: false, files: [], unreadable: null };
  }
  if (!stat.isDirectory()) {
    return { exists: true, isDirectory: false, files: [], unreadable: "rules path is not a directory" };
  }
  try {
    const entries = fs.readdirSync(rulesDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    const files = entries.map((entry) => {
      const filePath = path.join(rulesDir, entry.name);
      const isFile = entry.isFile();
      const content = isFile ? readText(filePath) : null;
      return {
        name: entry.name,
        path: filePath,
        isFile,
        isCursorRule: isFile && (entry.name.endsWith(".mdc") || entry.name.endsWith(".md")),
        hasBuffyMindReference:
          typeof content === "string" && /buffy\s*mind|personal-memory|get_memory_policy/i.test(content),
        managedByBuffyMind: entry.name === RULE_FILENAME && typeof content === "string" && hasManagedMarkers(content),
      };
    });
    return { exists: true, isDirectory: true, files, unreadable: null };
  } catch (error) {
    return {
      exists: true,
      isDirectory: true,
      files: [],
      unreadable: error instanceof Error ? error.message : String(error),
    };
  }
}

function buildDiscovery() {
  const cursorDir = path.join(homeDir, ".cursor");
  const rulesDir = path.join(cursorDir, "rules");
  const target = path.join(rulesDir, RULE_FILENAME);
  const cursorStat = statType(cursorDir);
  const directory = readRulesDirectory(rulesDir);
  const targetContent = statType(target)?.isFile() ? readText(target) : null;
  const targetExists = targetContent !== null;
  const normalized = targetExists ? normalize(targetContent) : null;
  const managed = targetContent !== null && hasManagedMarkers(targetContent);

  let targetState;
  if (!targetExists) targetState = "absent";
  else if (normalized === TEMPLATE) targetState = "managed-current";
  else if (managed) targetState = "managed-different";
  else targetState = "conflict-unrelated-file";

  let proposed;
  if (targetState === "absent") {
    proposed = {
      path: target,
      relativePath: path.join(".cursor", "rules", RULE_FILENAME),
      action: "create",
      reason: "No BuffyMind Cursor rule exists. Create the dedicated buffymind.mdc file with alwaysApply: true.",
    };
  } else if (targetState === "managed-current") {
    proposed = {
      path: target,
      relativePath: path.join(".cursor", "rules", RULE_FILENAME),
      action: "unchanged",
      reason: "The BuffyMind Cursor rule already exists and matches the stable bootstrap.",
    };
  } else if (targetState === "managed-different") {
    proposed = {
      path: target,
      relativePath: path.join(".cursor", "rules", RULE_FILENAME),
      action: "preserve-existing",
      reason:
        "A BuffyMind-managed rule already exists with different content. It is preserved and not overwritten; do not re-import it unless you intentionally want a new conflict review.",
    };
  } else {
    proposed = {
      path: target,
      relativePath: path.join(".cursor", "rules", RULE_FILENAME),
      action: "conflict",
      reason:
        "An unrelated buffymind.mdc already exists. It is preserved and not overwritten. Choose a manual resolution before using BuffyMind here.",
    };
  }

  const existingConfigurations = [];
  if (targetExists) {
    existingConfigurations.push({
      path: target,
      provider: "cursor",
      kind:
        targetState === "conflict-unrelated-file"
          ? "unrelated-file"
          : targetState === "managed-different"
            ? "bootstrap-different"
            : "bootstrap",
    });
  }
  for (const file of directory.files) {
    if (file.name === RULE_FILENAME) continue;
    if (file.hasBuffyMindReference) {
      existingConfigurations.push({ path: file.path, provider: "cursor", kind: "other-rule-reference" });
    }
  }

  return {
    command,
    homeDir,
    cursorDir,
    rulesDir,
    cursorDirExists: Boolean(cursorStat?.isDirectory()),
    rulesDirExists: directory.exists && directory.isDirectory,
    rulesDirUnreadable: directory.unreadable,
    template: {
      path: TEMPLATE_FILE,
      validFrontmatter: FRONTMATTER.test(TEMPLATE),
      filename: RULE_FILENAME,
    },
    target: {
      path: target,
      exists: targetExists,
      state: targetState,
      managedByBuffyMind: managed,
      matchesTemplate: normalized === TEMPLATE,
    },
    rulesFiles: directory.files,
    existingConfigurations,
    proposed,
    importWorkflow: [
      "Settings -> Import setup",
      "Import again (if Setup imported is shown)",
      "Scan again (or Scan this computer)",
      "Cursor -> buffymind.mdc (Instructions)",
      "Import once and confirm Freebuff reports it as imported or already imported",
    ],
    oneTimeImport:
      "Import the Cursor rule once. Never rename the file or create another source to bypass a conflict. Policy updates are served by get_memory_policy on personal-memory and do not require reimporting.",
    compatibilityNotes: [
      "Freebuff detects Cursor rules under ~/.cursor/rules with .mdc frontmatter alwaysApply: true.",
      "The script never calls Freebuff APIs and cannot see account-side imports; it only manages the local file.",
      "If a future Freebuff version does not list buffymind.mdc in Import setup, do not rename it. Use a supported project-level AGENTS.md or CLAUDE.md fallback and check the troubleshooting guide.",
      "If the personal-memory connector is unavailable or disabled, get_memory_policy is missing or fails, or the policy returns enabled: false, no memory is read or written; chat continues normally without retrying or using other memory servers. Verify the connector name, URL, token, and MEMORY_POLICY_ENABLED flag before importing.",
    ],
    manualSteps: [
      "Register and enable the remote Custom MCP connector named personal-memory before importing.",
      "Run node scripts/setup-bootstrap.mjs apply to create ~/.cursor/rules/buffymind.mdc.",
      "Open Freebuff > Settings > Import setup. If Setup imported is shown, click Import again; then click Scan again.",
      "Under Cursor, select buffymind.mdc (Instructions).",
      "Click Import once. If Freebuff reports a conflict or already imported, keep the existing import; do not rename or recreate the file.",
      "Start a new chat without mentioning BuffyMind and verify that get_memory_policy is called on personal-memory.",
      "Policy updates and MEMORY_POLICY_ENABLED changes are deployed on the Worker and fetched through get_memory_policy; do not re-import the bootstrap. Functional uninstall uses this script's remove command and preserves Cloudflare data by default.",
    ],
  };
}

function applyBootstrap(report) {
  if (report.rulesDirUnreadable) {
    return {
      ...report,
      result: {
        changed: false,
        action: "error",
        path: report.target.path,
        message: "Cursor rules path is not usable: " + report.rulesDirUnreadable,
      },
      exitCode: 1,
    };
  }
  if (report.proposed.action === "unchanged") {
    return {
      ...report,
      result: {
        changed: false,
        action: "unchanged",
        path: report.target.path,
        message: "The BuffyMind Cursor rule already exists and is up to date. No other file was modified.",
      },
      exitCode: 0,
    };
  }
  if (report.proposed.action === "preserve-existing" || report.proposed.action === "conflict") {
    return {
      ...report,
      result: {
        changed: false,
        action: report.proposed.action,
        path: report.target.path,
        message:
          report.proposed.action === "conflict"
            ? "Existing unrelated file left unchanged. Move or review it manually before running apply."
            : "Existing BuffyMind-managed file left unchanged. Do not re-import or overwrite it automatically.",
      },
      exitCode: report.proposed.action === "conflict" ? 1 : 0,
    };
  }
  const cursorStat = statType(report.cursorDir);
  if (cursorStat && !cursorStat.isDirectory()) {
    return {
      ...report,
      result: {
        changed: false,
        action: "error",
        path: report.target.path,
        message: "~/.cursor exists but is not a directory. Nothing was changed.",
      },
      exitCode: 1,
    };
  }
  try {
    fs.mkdirSync(report.rulesDir, { recursive: true });
    fs.writeFileSync(report.target.path, TEMPLATE, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    if (error && error.code === "EEXIST") {
      return {
        ...report,
        result: {
          changed: false,
          action: "conflict",
          path: report.target.path,
          message: "File appeared during setup and was left unchanged.",
        },
        exitCode: 1,
      };
    }
    throw error;
  }
  return {
    ...report,
    result: {
      changed: true,
      action: "create",
      path: report.target.path,
      message: "Created only the dedicated buffymind.mdc rule. Other configurations were not modified.",
    },
    exitCode: 0,
  };
}

function removeBootstrap(report) {
  if (!report.target.exists) {
    return {
      ...report,
      result: {
        changed: false,
        action: "absent",
        path: report.target.path,
        message: "No local BuffyMind Cursor rule exists. Nothing was changed.",
      },
      exitCode: 0,
    };
  }
  if (!report.target.managedByBuffyMind) {
    return {
      ...report,
      result: {
        changed: false,
        action: "conflict",
        path: report.target.path,
        message: "Existing buffymind.mdc is not a BuffyMind-managed file and was left unchanged.",
      },
      exitCode: 1,
    };
  }
  try {
    fs.rmSync(report.target.path, { force: true });
  } catch (error) {
    return {
      ...report,
      result: {
        changed: false,
        action: "error",
        path: report.target.path,
        message: "Could not remove the file: " + (error instanceof Error ? error.message : String(error)),
      },
      exitCode: 1,
    };
  }
  return {
    ...report,
    result: {
      changed: true,
      action: "removed",
      path: report.target.path,
      message:
        "Removed only the local buffymind.mdc file. Other files were preserved. An instruction already imported into Freebuff is not changed by this script; no private Freebuff APIs were used.",
    },
    exitCode: 0,
  };
}

function renderHuman(report) {
  const lines = [];
  lines.push("BuffyMind Cursor rule setup (" + report.command + ")");
  lines.push("Home directory: " + report.homeDir);
  lines.push("Cursor rules directory: " + report.rulesDir);
  lines.push(
    "Rules directory: " +
      (report.rulesDirUnreadable
        ? "error (" + report.rulesDirUnreadable + ")"
        : report.rulesDirExists
          ? "present"
          : "absent"),
  );
  lines.push("BuffyMind rule: " + report.target.path);
  lines.push("Target state: " + report.target.state);
  if (report.rulesFiles.length > 0) {
    lines.push("");
    lines.push("Existing Cursor rule files:");
    for (const file of report.rulesFiles) {
      lines.push("  - " + file.name + (file.name === RULE_FILENAME ? " (BuffyMind target)" : ""));
    }
  }
  if (report.existingConfigurations.length > 0) {
    lines.push("");
    lines.push("Existing BuffyMind-related configurations:");
    for (const entry of report.existingConfigurations) {
      lines.push("  - " + entry.path + " (" + entry.kind + ")");
    }
  }
  lines.push("");
  lines.push("Proposal: " + report.proposed.action);
  lines.push("Reason: " + report.proposed.reason);
  lines.push("");
  lines.push("One-time import: " + report.oneTimeImport);
  lines.push("");
  lines.push("Official import workflow: Settings -> Import setup -> (Import again if shown) -> Scan again -> Cursor -> buffymind.mdc (Instructions) -> Import once.");
  lines.push("");
  lines.push("Manual workflow:");
  report.manualSteps.forEach((step, index) => lines.push("  " + (index + 1) + ". " + step));
  lines.push("");
  lines.push("Compatibility notes:");
  for (const note of report.compatibilityNotes) lines.push("  - " + note);
  if (report.result) {
    lines.push("");
    lines.push("Result (" + report.result.action + "): " + report.result.message);
  }
  return lines.join("\n");
}

let report = buildDiscovery();
let exitCode = 0;
if (command === "apply") {
  const applied = applyBootstrap(report);
  report = applied;
  exitCode = applied.exitCode;
} else if (command === "remove") {
  const removed = removeBootstrap(report);
  report = removed;
  exitCode = removed.exitCode;
}

if (json) {
  const { exitCode: _ignored, ...publicReport } = report;
  console.log(JSON.stringify(publicReport, null, 2));
} else {
  console.log(renderHuman(report));
}
process.exit(exitCode);
