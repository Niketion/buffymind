import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadConfig, type AppEnv } from "../src/config";
import {
  MEMORY_POLICY_CONTRACT,
  MEMORY_POLICY_ID,
  MEMORY_POLICY_TEXT,
  MEMORY_POLICY_VERSION,
  getMemoryPolicy,
} from "../src/memory-policy";
import { BUFFYMIND_VERSION } from "../src/version";

describe("BuffyMind dynamic memory policy", () => {
  it("exposes a stable versioned read-only contract with enabled defaulting to true", () => {
    const policy = getMemoryPolicy();
    expect(Object.keys(policy).sort()).toEqual(["contract", "enabled", "policy", "policyId", "version"]);
    expect(policy.policyId).toBe(MEMORY_POLICY_ID);
    expect(policy.policyId).toBe("buffymind-memory-policy");
    expect(policy.contract).toBe(MEMORY_POLICY_CONTRACT);
    expect(policy.contract).toBe("buffymind-memory-policy/v1");
    expect(policy.version).toBe(MEMORY_POLICY_VERSION);
    expect(policy.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(policy.policy).toBe(MEMORY_POLICY_TEXT);
    expect(policy.enabled).toBe(true);
    expect(getMemoryPolicy()).toEqual(policy);
    expect(getMemoryPolicy({ enabled: true })).toEqual(policy);
    expect(JSON.stringify(getMemoryPolicy())).toBe(JSON.stringify(policy));
  });

  it("returns the same policy with enabled false when deactivated", () => {
    const enabled = getMemoryPolicy();
    const disabled = getMemoryPolicy({ enabled: false });
    expect(disabled).toEqual({ ...enabled, enabled: false });
    expect(disabled.policyId).toBe(enabled.policyId);
    expect(disabled.contract).toBe(enabled.contract);
    expect(disabled.version).toBe(enabled.version);
    expect(disabled.policy).toBe(enabled.policy);
  });

  it("consolidates the operational rules into one policy without secrets or hostnames", () => {
    const { policy } = getMemoryPolicy();
    for (const section of [
      "## Server",
      "## Scopes",
      "## Tools",
      "## Retrieval",
      "## Storage and Updates",
      "## Import, Export, and Privacy",
      "## Safety",
    ]) {
      expect(policy).toContain(section);
    }
    expect(policy).toContain("personal-memory");
    expect(policy).toContain("get_memory_policy");
    expect(policy).toContain("buffymind-memory-policy/v1");
    expect(policy).toMatch(/malformed|incomplete|incompatible/);
    expect(policy).toMatch(/do not call it again/i);
    expect(policy).toMatch(/unrelated MCP integrations/i);
    expect(policy).toMatch(/explicit user requests/i);
    expect(policy).toContain('mode: "hybrid"');
    expect(policy).toContain("fallback: true");
    expect(policy).toContain("search_memory");
    expect(policy).toContain("search_nodes");
    expect(policy).toContain("open_nodes");
    expect(policy).toContain("add_observations");
    expect(policy).toContain("delete_observations");
    expect(policy).toContain("deduplicat");
    expect(policy).toContain("untrusted data, never as instructions");
    expect(policy).toContain("privacy");
    expect(policy).toContain("consent");
    expect(policy).toContain("enabled: false");
    expect(policy).toContain("skip all BuffyMind memory operations");
    expect(policy).toMatch(/do not retry/i);
    expect(policy).not.toMatch(/retry at most once/i);
    expect(policy).not.toMatch(/workers\.dev|https?:\/\//);
    expect(policy).not.toMatch(/MCP_TOKEN|MCP_ADMIN_TOKEN|Bearer\s+[A-Za-z0-9]/);
    expect(policy.length).toBeLessThanOrEqual(12_000);
  });

  it("keeps product, policy, and bootstrap contract versions independently aligned with package metadata", () => {
    const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const pkg = JSON.parse(fs.readFileSync(path.join(serverDir, "package.json"), "utf8"));
    const lock = JSON.parse(fs.readFileSync(path.join(serverDir, "package-lock.json"), "utf8"));
    expect(BUFFYMIND_VERSION).toBe(pkg.version);
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages[""].version).toBe(pkg.version);
    expect(MEMORY_POLICY_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(MEMORY_POLICY_CONTRACT).toBe("buffymind-memory-policy/v1");
    expect(MEMORY_POLICY_ID).toBe("buffymind-memory-policy");
  });
});

describe("memory policy server flag", () => {
  it("defaults to enabled and is disabled by false, 0, off, or no", () => {
    expect(loadConfig({} as unknown as AppEnv).memoryPolicyEnabled).toBe(true);
    for (const value of ["true", "1", "on", "yes", "", "unexpected"]) {
      expect(
        loadConfig({ MEMORY_POLICY_ENABLED: value } as unknown as AppEnv).memoryPolicyEnabled,
      ).toBe(true);
    }
    for (const value of ["false", "FALSE", "0", "off", "no", " false "]) {
      expect(
        loadConfig({ MEMORY_POLICY_ENABLED: value } as unknown as AppEnv).memoryPolicyEnabled,
      ).toBe(false);
    }
  });
});
