import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const at = "2026-12-08T02:00:00.000000009Z";
const meta = { observedAt: at, availability: "unavailable", source: "synthetic", scope: "kernel_visible" };
const sample = {
  instance: "local-api", observedAt: at,
  cpu: { ...meta, percent: null },
  memory: { ...meta, percent: null, totalBytes: null, usedBytes: null, availableBytes: null },
  load: { ...meta, values: null },
  uptime: { ...meta, seconds: null },
  storage: [],
};
const unknown = { memoryUsagePercent: null, cpuUsagePercent: null, diskUsagePercent: null, bootTime: null, LoadAverage: null };
const info = {
  status: unknown,
  version: { engineVersion: null, majorVersion: null, engineVersionTimestamp: null, majorVersionTimestamp: null,
    OSPlatform: "linux", OSVersion: null, goVersion: "synthetic", revision: null, modified: null },
  basic: { ip: null, systemName: "ADTR", companyName: null, officialWebsite: null },
  upgrade: { upgradeEngineVersion: null, upgradeMajorVersion: null },
  systemCurrentTime: at, capabilities: {},
};
afterEach(() => vi.unstubAllGlobals());

const states = [
  ["fresh", sample, "available", false, undefined, true],
  ["no samples", null, "unavailable", false, "no_samples", true],
  ["clock skew", sample, "unavailable", false, "clock_skew", true],
  ["stale sample", sample, "unavailable", true, "stale_sample", true],
  ["available without a snapshot", null, "available", false, undefined, false],
  ["stale without a snapshot", null, "unavailable", true, "stale_sample", false],
  ["available but stale", sample, "available", true, "stale_sample", false],
  ["metric-only state without a snapshot", null, "warming_up", false, "no_samples", false],
  ["metric-only state with a snapshot", sample, "unsupported", false, undefined, false],
] as const;

for (const endpoint of ["info", "current"] as const) {
  const path = endpoint === "info" ? "/api/system/info" : "/api/system/resources/current?instance=local-api";
  for (const availableSince of [null, at]) {
    it.each(states)(endpoint + " " + String(availableSince) + " %s", async (_label, snapshot, availability, stale, reason, accepted) => {
      const current = { instance: "local-api", snapshot, availability, stale, reason, checkedAt: at, availableSince };
      const body = endpoint === "info" ? { ...info, current } : current;
      const fetcher = vi.fn(async () => Response.json(body));
      vi.stubGlobal("fetch", fetcher);
      const signal = new AbortController().signal;
      const result = systemAPI[endpoint](signal);
      if (accepted) await expect(result).resolves.toEqual(JSON.parse(JSON.stringify(body)));
      else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
      expect(fetcher).toHaveBeenCalledWith(path, expect.objectContaining({ method: "GET", signal }));
    });
  }
}
