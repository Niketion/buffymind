import { afterEach, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SCRIPT = path.join(ROOT, "scripts", "setup-bootstrap.mjs");
const TEMPLATE = path.join(ROOT, "freebuff", "buffymind.mdc");

async function runScript(args: string[]) {
  return await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { env: { ...process.env } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function tempHome() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "buffymind-cursor-"));
  tempDirs.push(dir);
  return dir;
}

function rulePath(home: string) {
  return path.join(home, ".cursor", "rules", "buffymind.mdc");
}

describe("setup-bootstrap Cursor rule helper", () => {
  it("reports an absent configuration read-only and proposes the dedicated Cursor rule", async () => {
    const home = tempHome();
    const result = await runScript(["status", "--home", home, "--json"]);
    expect(result.code).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.rulesDirExists).toBe(false);
    expect(report.target.exists).toBe(false);
    expect(report.target.state).toBe("absent");
    expect(report.proposed.action).toBe("create");
    expect(report.proposed.relativePath).toBe(path.join(".cursor", "rules", "buffymind.mdc"));
    expect(report.template.validFrontmatter).toBe(true);
    expect(report.importWorkflow.join(" ")).toContain("Scan again");
    expect(report.importWorkflow.join(" ")).toContain("Cursor");
    expect(report.importWorkflow.join(" ")).toContain("buffymind.mdc");
    expect(report.manualSteps.join(" ")).toContain("Import setup");
    expect(report.manualSteps.join(" ")).toContain("personal-memory");
    expect(report.manualSteps.join(" ")).toContain("get_memory_policy");
    expect(report.oneTimeImport).toContain("Never rename");
    expect(fs.existsSync(path.join(home, ".cursor"))).toBe(false);
  });

  it("creates only buffymind.mdc with alwaysApply frontmatter, is idempotent and removes safely", async () => {
    const home = tempHome();
    const rulesDir = path.join(home, ".cursor", "rules");
    fs.mkdirSync(rulesDir, { recursive: true });
    const existingRule = path.join(rulesDir, "existing.mdc");
    fs.writeFileSync(existingRule, "---\nalwaysApply: true\n---\nExisting user rule\n", "utf8");

    const first = await runScript(["apply", "--home", home, "--json"]);
    expect(first.code).toBe(0);
    const firstReport = JSON.parse(first.stdout);
    expect(firstReport.result.action).toBe("create");
    expect(firstReport.result.changed).toBe(true);
    const target = rulePath(home);
    const created = fs.readFileSync(target, "utf8");
    expect(created).toBe(fs.readFileSync(TEMPLATE, "utf8").replace(/\r\n/g, "\n"));
    expect(created.startsWith("---\n")).toBe(true);
    expect(created).toMatch(/alwaysApply:\s*true/);
    expect(created).toContain("get_memory_policy");
    expect(created).toContain("personal-memory");
    expect(created).not.toMatch(/workers\.dev|Bearer\s+/);
    expect(fs.readFileSync(existingRule, "utf8")).toBe("---\nalwaysApply: true\n---\nExisting user rule\n");
    expect(fs.readdirSync(rulesDir).sort()).toEqual(["buffymind.mdc", "existing.mdc"]);

    const second = await runScript(["apply", "--home", home, "--json"]);
    expect(second.code).toBe(0);
    const secondReport = JSON.parse(second.stdout);
    expect(secondReport.result.action).toBe("unchanged");
    expect(secondReport.result.changed).toBe(false);
    expect(secondReport.target.state).toBe("managed-current");
    expect(fs.readFileSync(target, "utf8")).toBe(created);
    expect(fs.readdirSync(rulesDir).sort()).toEqual(["buffymind.mdc", "existing.mdc"]);

    const status = await runScript(["status", "--home", home, "--json"]);
    expect(status.code).toBe(0);
    const statusReport = JSON.parse(status.stdout);
    expect(statusReport.existingConfigurations.some((item: { path: string }) => item.path === target)).toBe(true);
    expect(statusReport.rulesFiles.some((item: { name: string }) => item.name === "existing.mdc")).toBe(true);

    const removed = await runScript(["remove", "--home", home, "--json"]);
    expect(removed.code).toBe(0);
    const removedReport = JSON.parse(removed.stdout);
    expect(removedReport.result.action).toBe("removed");
    expect(removedReport.result.message).toContain("no private Freebuff APIs");
    expect(fs.existsSync(target)).toBe(false);
    expect(fs.readFileSync(existingRule, "utf8")).toBe("---\nalwaysApply: true\n---\nExisting user rule\n");

    const removedAgain = await runScript(["remove", "--home", home, "--json"]);
    expect(removedAgain.code).toBe(0);
    expect(JSON.parse(removedAgain.stdout).result.action).toBe("absent");
  });

  it("never overwrites an unrelated buffymind.mdc and preserves it on remove", async () => {
    const home = tempHome();
    const target = rulePath(home);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const original = "user custom content without BuffyMind markers\n";
    fs.writeFileSync(target, original, "utf8");

    const status = await runScript(["status", "--home", home, "--json"]);
    expect(status.code).toBe(0);
    const statusReport = JSON.parse(status.stdout);
    expect(statusReport.target.state).toBe("conflict-unrelated-file");
    expect(statusReport.proposed.action).toBe("conflict");
    expect(statusReport.existingConfigurations[0].kind).toBe("unrelated-file");

    const apply = await runScript(["apply", "--home", home, "--json"]);
    expect(apply.code).toBe(1);
    expect(JSON.parse(apply.stdout).result.action).toBe("conflict");
    expect(fs.readFileSync(target, "utf8")).toBe(original);

    const remove = await runScript(["remove", "--home", home, "--json"]);
    expect(remove.code).toBe(1);
    expect(JSON.parse(remove.stdout).result.action).toBe("conflict");
    expect(fs.readFileSync(target, "utf8")).toBe(original);
  });

  it("preserves an existing BuffyMind-managed rule with different content", async () => {
    const home = tempHome();
    const target = rulePath(home);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const older = [
      "---",
      "description: BuffyMind persistent memory bootstrap",
      "alwaysApply: true",
      "---",
      "<!-- buffymind:bootstrap:start -->",
      "older stable bootstrap text",
      "<!-- buffymind:bootstrap:end -->",
      "",
    ].join("\n");
    fs.writeFileSync(target, older, "utf8");

    const status = await runScript(["status", "--home", home, "--json"]);
    expect(JSON.parse(status.stdout).target.state).toBe("managed-different");
    const apply = await runScript(["apply", "--home", home, "--json"]);
    expect(apply.code).toBe(0);
    expect(JSON.parse(apply.stdout).result.action).toBe("preserve-existing");
    expect(fs.readFileSync(target, "utf8")).toBe(older);

    const remove = await runScript(["remove", "--home", home, "--json"]);
    expect(remove.code).toBe(0);
    expect(fs.existsSync(target)).toBe(false);
  });

  it("reports an unusable rules path gracefully without writing", async () => {
    const home = tempHome();
    fs.mkdirSync(path.join(home, ".cursor"), { recursive: true });
    fs.writeFileSync(path.join(home, ".cursor", "rules"), "not a directory", "utf8");
    const apply = await runScript(["apply", "--home", home, "--json"]);
    expect(apply.code).toBe(1);
    const report = JSON.parse(apply.stdout);
    expect(report.result.action).toBe("error");
    expect(report.rulesDirUnreadable).toContain("not a directory");
    expect(fs.readFileSync(path.join(home, ".cursor", "rules"), "utf8")).toBe("not a directory");
  });

  it("ships an opt-out bootstrap and pointer skill that skip memory without retries", () => {
    const template = fs.readFileSync(TEMPLATE, "utf8");
    expect(template).toContain("First check whether the `personal-memory` MCP connector is available and enabled.");
    expect(template).toContain("connector is unavailable or disabled");
    expect(template).toContain("get_memory_policy` is missing");
    expect(template).toContain("enabled: false");
    expect(template).toContain("skip all BuffyMind memory operations for this conversation");
    expect(template).toContain("Continue normally.");
    expect(template).toContain("Do not retry.");
    expect(template).toContain("Do not use other memory servers.");
    expect(template).not.toMatch(/retry at most once/i);
    expect(template).not.toMatch(/workers\.dev|Bearer\s+/);

    const skill = fs.readFileSync(
      path.join(ROOT, "freebuff", "skills", "personal-memory", "SKILL.md"),
      "utf8",
    );
    expect(skill).toContain("name: personal-memory");
    expect(skill).toContain("get_memory_policy");
    expect(skill).toContain("enabled: false");
    expect(skill).toContain("Do not retry.");
    expect(skill).toContain("Do not use other memory servers.");
    expect(skill).not.toMatch(/retry at most once/i);
    expect(skill).not.toMatch(/workers\.dev|Bearer\s+|MCP_TOKEN/);
  });

  it("prints the official Import Setup workflow in human output", async () => {
    const home = tempHome();
    const result = await runScript(["status", "--home", home]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Settings -> Import setup");
    expect(result.stdout).toContain("Scan again");
    expect(result.stdout).toContain("Cursor -> buffymind.mdc (Instructions)");
    expect(result.stdout).toContain("Import again");
    expect(result.stdout).toContain("Never rename");
    expect(result.stdout).toContain("get_memory_policy");
  });
});
