import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const at = "2026-12-07T00:00:00Z";
const meta = { observedAt: at, availability: "available", source: "proc_uptime", scope: "kernel_visible" };
const snapshot = {
  instance: "local-api", observedAt: at,
  cpu: { ...meta, percent: 0 },
  memory: { ...meta, totalBytes: "2", usedBytes: "1", availableBytes: "1", percent: 50 },
  load: { ...meta, values: { one: 0, five: 0, fifteen: 0 } },
  storage: [],
};
afterEach(() => vi.unstubAllGlobals());

for (const endpoint of ["current", "info"] as const) {
  it.each([
    ["available zero", "available", 0, false, true],
    ["available safe max", "available", Number.MAX_SAFE_INTEGER, false, true],
    ["unavailable null", "unavailable", null, false, true],
    ["unsupported null", "unsupported", null, false, true],
    ["stale wrapper retains sample", "available", 12, true, true],
    ["available null", "available", null, false, false],
    ["stale cannot hide invalid sample", "available", null, true, false],
    ["unavailable with zero", "unavailable", 0, false, false],
    ["unsupported with value", "unsupported", 1, false, false],
    ["missing seconds", "available", undefined, false, false],
    ["fractional", "available", 0.5, false, false],
    ["unsafe", "available", Number.MAX_SAFE_INTEGER + 1, false, false],
  ] as const)(endpoint + " %s", async (_label, availability, seconds, stale, accepted) => {
    const current = { instance: "local-api", availability: stale ? "unavailable" : "available", stale, availableSince: at, checkedAt: at,
      snapshot: { ...snapshot, uptime: { ...meta, availability, seconds } },
    };
    const status = { memoryUsagePercent: stale ? null : 50, cpuUsagePercent: stale ? null : 0, diskUsagePercent: null,
      bootTime: !stale && availability === "available" ? seconds ?? null : null,
      LoadAverage: stale ? null : snapshot.load.values,
    };
    const info = { status, current, systemCurrentTime: at,
      version: { engineVersion: null, majorVersion: null, engineVersionTimestamp: null, majorVersionTimestamp: null, OSPlatform: "linux", OSVersion: null, goVersion: "go1.27.1", revision: null, modified: null },
      basic: { ip: null, systemName: "ADTR", companyName: null, officialWebsite: null },
      upgrade: { upgradeEngineVersion: null, upgradeMajorVersion: null },
      capabilities: { engine: "not_configured" },
    };
    const body = endpoint === "current" ? current : info;
    const fetcher = vi.fn(async () => Response.json(body));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    const request = systemAPI[endpoint](signal);
    if (accepted) await expect(request).resolves.toEqual(body);
    else await expect(request).rejects.toMatchObject({ code: "invalid_response" });
    expect(fetcher).toHaveBeenCalledWith(endpoint === "current" ? "/api/system/resources/current?instance=local-api" : "/api/system/info", expect.objectContaining({ method: "GET", signal }));
  });
}
