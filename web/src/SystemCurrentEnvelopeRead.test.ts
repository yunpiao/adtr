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

const infoClockCases = [
  ["same nanosecond", at, at, true],
  ["offset represents same instant", "2026-12-08T11:00:00.000000009+09:00", at, true],
  ["shorter fraction represents same instant", "2026-12-08T02:00:00.1Z", "2026-12-08T02:00:00.100000000Z", true],
  ["offset crosses midnight", "2026-12-07T21:00:00.000000009-05:00", at, true],
  ["differs by one nanosecond", "2026-12-08T02:00:00.000000008Z", at, false],
  ["differs by one second", "2026-12-08T02:00:01.000000009Z", at, false],
  ["same wall time, different zone", "2026-12-08T02:00:00.000000009+09:00", at, false],
  ["rollover must not repair invalid date", "2026-11-31T02:00:00Z", "2026-12-01T02:00:00Z", false],
  ["date-only is not a server timestamp", "2026-12-08", "2026-12-08T00:00:00Z", false],
  ["invalid checkedAt is not repaired", "2026-12-08T00:00:00Z", "2026-12-08", false],
] as const;

for (const [state, snapshot, availability, stale, reason] of states.slice(0, 4)) {
  it.each(infoClockCases)(state + " /info %s", async (_label, systemCurrentTime, checkedAt, accepted) => {
    const current = { instance: "local-api", snapshot, availability, stale, checkedAt, reason, availableSince: null };
    const body = { ...info, current, systemCurrentTime };
    const fetcher = vi.fn(async () => Response.json(body));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    const response = systemAPI.info(signal);
    if (accepted) await expect(response).resolves.toEqual(JSON.parse(JSON.stringify(body)));
    else await expect(response).rejects.toMatchObject({ code: "invalid_response" });
    expect(fetcher).toHaveBeenCalledWith("/api/system/info", expect.objectContaining({ method: "GET", signal }));
  });
}

it.each([401, 403, 503])("/info preserves HTTP %s before clock validation", async status => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "forbidden" }, { status })));
  await expect(systemAPI.info(new AbortController().signal)).rejects.toMatchObject({ status });
});
