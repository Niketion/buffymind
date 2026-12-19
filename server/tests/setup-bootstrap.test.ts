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

function createDirLink(target: string, link: string) {
  fs.symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");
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

  it("ships a minimal validated bootstrap and pointer skill that skip invalid or disabled policy responses once", () => {
    const template = fs.readFileSync(TEMPLATE, "utf8");
    expect(template).toContain("Check whether `personal-memory` is available and enabled.");
    expect(template).toContain("connector is unavailable or disabled");
    expect(template).toContain("get_memory_policy` is missing");
    expect(template).toContain('policyId: "buffymind-memory-policy"');
    expect(template).toContain('contract: "buffymind-memory-policy/v1"');
    expect(template).toContain("non-empty `policy` string");
    expect(template).toContain("non-empty `version` string");
    expect(template).toContain("enabled: true");
    expect(template).toMatch(/malformed, incomplete or incompatible/i);
    expect(template).toContain("reuse that result and do not call `get_memory_policy` again");
    expect(template).toContain("skip all BuffyMind memory operations for this conversation");
    expect(template).toContain("Continue normally.");
    expect(template).toContain("Do not retry");
    expect(template).toContain("do not automatically substitute another memory server");
    expect(template).toContain("Unrelated MCP integrations and explicit user requests remain allowed");
    expect(template).not.toMatch(/retry at most once/i);
    expect(template).not.toMatch(/workers\.dev|Bearer\s+/);

    const skill = fs.readFileSync(
      path.join(ROOT, "freebuff", "skills", "personal-memory", "SKILL.md"),
      "utf8",
    );
    expect(skill).toContain("name: personal-memory");
    expect(skill).toContain("get_memory_policy");
    expect(skill).toContain('policyId: "buffymind-memory-policy"');
    expect(skill).toContain('contract: "buffymind-memory-policy/v1"');
    expect(skill).toContain("non-empty `policy` string");
    expect(skill).toContain("non-empty `version` string");
    expect(skill).toContain("enabled: true");
    expect(skill).toMatch(/malformed, incomplete, incompatible/i);
    expect(skill).toContain("do not call `get_memory_policy` again");
    expect(skill).toContain("Do not retry");
    expect(skill).toContain("do not automatically substitute another memory server");
    expect(skill).toContain("Unrelated MCP integrations and explicit user requests remain allowed");
    expect(skill).toContain("Disabling this optional skill does not deactivate an imported bootstrap rule.");
    expect(skill).not.toMatch(/retry at most once/i);
    expect(skill).not.toMatch(/workers\.dev|Bearer\s+|MCP_TOKEN/);
  });

  it("refuses a symbolic link or Windows junction at .cursor/rules and preserves the link target", async () => {
    const home = tempHome();
    const outside = path.join(home, "outside-rules");
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, "user.mdc"), "unrelated user rule\n", "utf8");
    fs.mkdirSync(path.join(home, ".cursor"), { recursive: true });
    const rulesLink = path.join(home, ".cursor", "rules");
    try {
      createDirLink(outside, rulesLink);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      if (code === "EPERM" || code === "EACCES") return;
      throw error;
    }

    const status = await runScript(["status", "--home", home, "--json"]);
    expect(status.code).toBe(0);
    const report = JSON.parse(status.stdout);
    expect(report.rulesDirUnreadable).toMatch(/symbolic link or junction/i);
    expect(report.proposed.action).toBe("error");
    expect(report.rulesFiles).toEqual([]);

    const apply = await runScript(["apply", "--home", home, "--json"]);
    expect(apply.code).toBe(1);
    expect(JSON.parse(apply.stdout).result.action).toBe("error");
    expect(fs.existsSync(path.join(outside, "buffymind.mdc"))).toBe(false);
    expect(fs.readFileSync(path.join(outside, "user.mdc"), "utf8")).toBe("unrelated user rule\n");

    const remove = await runScript(["remove", "--home", home, "--json"]);
    expect(remove.code).toBe(1);
    expect(JSON.parse(remove.stdout).result.action).toBe("error");
    expect(fs.readFileSync(path.join(outside, "user.mdc"), "utf8")).toBe("unrelated user rule\n");
  });

  it("refuses a symbolic link or junction at the buffymind.mdc target and preserves its destination", async () => {
    const home = tempHome();
    const outside = path.join(home, "outside-target");
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, "keep.txt"), "keep me\n", "utf8");
    fs.mkdirSync(path.join(home, ".cursor", "rules"), { recursive: true });
    const target = rulePath(home);
    try {
      createDirLink(outside, target);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      if (code === "EPERM" || code === "EACCES") return;
      throw error;
    }

    const status = await runScript(["status", "--home", home, "--json"]);
    expect(status.code).toBe(0);
    const report = JSON.parse(status.stdout);
    expect(report.target.state).toBe("conflict-symlink");
    expect(report.proposed.action).toBe("conflict");
    expect(report.rulesFiles.some((item: { name: string; isSymbolicLink: boolean }) => item.name === "buffymind.mdc" && item.isSymbolicLink)).toBe(true);

    const apply = await runScript(["apply", "--home", home, "--json"]);
    expect(apply.code).toBe(1);
    expect(JSON.parse(apply.stdout).result.action).toBe("conflict");
    const remove = await runScript(["remove", "--home", home, "--json"]);
    expect(remove.code).toBe(1);
    expect(JSON.parse(remove.stdout).result.action).toBe("conflict");
    expect(fs.readFileSync(path.join(outside, "keep.txt"), "utf8")).toBe("keep me\n");
  });

  it("rejects a directory at the buffymind.mdc path without deleting it", async () => {
    const home = tempHome();
    const target = rulePath(home);
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, "keep.txt"), "keep me\n", "utf8");

    const status = await runScript(["status", "--home", home, "--json"]);
    expect(JSON.parse(status.stdout).target.state).toBe("conflict-non-file");
    const apply = await runScript(["apply", "--home", home, "--json"]);
    expect(apply.code).toBe(1);
    expect(JSON.parse(apply.stdout).result.action).toBe("conflict");
    const remove = await runScript(["remove", "--home", home, "--json"]);
    expect(remove.code).toBe(1);
    expect(JSON.parse(remove.stdout).result.action).toBe("conflict");
    expect(fs.readFileSync(path.join(target, "keep.txt"), "utf8")).toBe("keep me\n");
  });

  it("handles invalid home paths gracefully without creating files", async () => {
    const root = tempHome();
    const homeFile = path.join(root, "home-file");
    fs.writeFileSync(homeFile, "not a directory\n", "utf8");
    const status = await runScript(["status", "--home", homeFile, "--json"]);
    expect(status.code).toBe(0);
    const report = JSON.parse(status.stdout);
    expect(report.configurationError).toContain("not a directory");
    expect(report.proposed.action).toBe("error");
    const apply = await runScript(["apply", "--home", homeFile, "--json"]);
    expect(apply.code).toBe(1);
    expect(JSON.parse(apply.stdout).result.action).toBe("error");
    const remove = await runScript(["remove", "--home", homeFile, "--json"]);
    expect(remove.code).toBe(1);
    expect(JSON.parse(remove.stdout).result.action).toBe("error");
    expect(fs.readFileSync(homeFile, "utf8")).toBe("not a directory\n");
    expect(fs.existsSync(path.join(homeFile, ".cursor"))).toBe(false);

    const missingHome = path.join(root, "missing-home");
    const missingApply = await runScript(["apply", "--home", missingHome, "--json"]);
    expect(missingApply.code).toBe(1);
    expect(JSON.parse(missingApply.stdout).result.action).toBe("error");
    expect(fs.existsSync(missingHome)).toBe(false);
  });

  it("leaves an unreadable target file unchanged when read permissions are enforced", async () => {
    if (process.platform === "win32") return;
    const home = tempHome();
    const target = rulePath(home);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const original =
      "---\nalwaysApply: true\n---\n<!-- buffymind:bootstrap:start -->\nprotected\n<!-- buffymind:bootstrap:end -->\n";
    fs.writeFileSync(target, original, "utf8");
    fs.chmodSync(target, 0o000);
    let enforced = false;
    try {
      try {
        fs.readFileSync(target, "utf8");
      } catch {
        enforced = true;
      }
      if (!enforced) return;
      const status = await runScript(["status", "--home", home, "--json"]);
      expect(JSON.parse(status.stdout).target.state).toBe("unreadable-file");
      expect(JSON.parse(status.stdout).proposed.action).toBe("error");
      const apply = await runScript(["apply", "--home", home, "--json"]);
      expect(apply.code).toBe(1);
      expect(JSON.parse(apply.stdout).result.action).toBe("error");
      const remove = await runScript(["remove", "--home", home, "--json"]);
      expect(remove.code).toBe(1);
      expect(JSON.parse(remove.stdout).result.action).toBe("error");
    } finally {
      fs.chmodSync(target, 0o600);
    }
    expect(fs.readFileSync(target, "utf8")).toBe(original);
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
