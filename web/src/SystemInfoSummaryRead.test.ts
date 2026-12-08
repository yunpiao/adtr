import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const when = "2026-10-07T08:00:00Z";
const info = {
  status: { memoryUsagePercent: null, cpuUsagePercent: null, diskUsagePercent: null, bootTime: null, LoadAverage: null },
  version: { engineVersion: null, majorVersion: null, engineVersionTimestamp: null, majorVersionTimestamp: null, OSPlatform: "linux", OSVersion: null, goVersion: "go1.27.1", revision: null, modified: null },
  basic: { ip: null, systemName: "ADTR", companyName: null, officialWebsite: null },
  upgrade: { upgradeEngineVersion: null, upgradeMajorVersion: null },
  systemCurrentTime: when,
  current: { instance: "local-api", availability: "unavailable", stale: false, reason: "no_samples", availableSince: null, checkedAt: when, snapshot: null },
  capabilities: { engine: "not_configured" },
};

const meta = { observedAt: when, availability: "available", source: "synthetic", scope: "kernel_visible" } as const;
const disk = (id: string) => ({ ...meta, id, mount: "/", fs: "overlay", totalBytes: "50", usedBytes: "10", freeBytes: "30", reservedBytes: "10", percent: 25 });
const snapshot = {
  instance: "local-api", observedAt: when, cpu: { ...meta, percent: 0 },
  memory: { ...meta, percent: 50, totalBytes: "4", usedBytes: "2", availableBytes: "2" },
  uptime: { ...meta, seconds: 102 },
  load: { ...meta, values: { one: 0, five: 0.5, fifteen: 1 } },
  storage: [disk("data"), disk("runtime-root")],
};
const fresh = { instance: "local-api", availability: "available", stale: false, checkedAt: when, availableSince: when, snapshot };
const projected = { memoryUsagePercent: 50, cpuUsagePercent: 0, diskUsagePercent: 25, bootTime: 102, LoadAverage: { ...snapshot.load.values } };
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["fresh projection", fresh, projected, true],
  ["fresh no runtime root", { ...fresh, snapshot: { ...snapshot, storage: [disk("data")] } }, { ...projected, diskUsagePercent: null }, true],
  ["stale snapshot retained", { ...fresh, availability: "unavailable", stale: true, reason: "stale_sample" }, info.status, true],
  ["unavailable snapshot retained", { ...fresh, availability: "unavailable", reason: "clock_skew" }, info.status, true],
  ["no samples", info.current, info.status, true],
  ["stale cannot show a known CPU", { ...fresh, availability: "unavailable", stale: true, reason: "stale_sample" }, { ...info.status, cpuUsagePercent: 0 }, false],
  ["unavailable cannot show uptime", { ...fresh, availability: "unavailable", reason: "clock_skew" }, { ...info.status, bootTime: 102 }, false],
  ["missing snapshot cannot show a known load", info.current, { ...info.status, LoadAverage: projected.LoadAverage }, false],
  ["wrong CPU", fresh, { ...projected, cpuUsagePercent: null }, false],
  ["wrong memory", fresh, { ...projected, memoryUsagePercent: 49 }, false],
  ["wrong disk", fresh, { ...projected, diskUsagePercent: 0 }, false],
  ["wrong uptime", fresh, { ...projected, bootTime: 101 }, false],
  ["wrong load component", fresh, { ...projected, LoadAverage: { ...projected.LoadAverage, fifteen: 2 } }, false],
  ["non-root disk cannot fill summary", { ...fresh, snapshot: { ...snapshot, storage: [disk("data")] } }, projected, false],
] as const)("%s", async (_label, current, status, allowed) => {
  const value = { ...info, current, status };
  const fetcher = vi.fn(async () => Response.json(value));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const read = systemAPI.info(signal);
  if (allowed) await expect(read).resolves.toEqual(value);
  else await expect(read).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledWith("/api/system/info", expect.objectContaining({ method: "GET", signal }));
});
