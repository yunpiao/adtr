import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const when = "2026-10-07T08:00:00Z";
const node = {
  instance: "local-api",
  hostName: null,
  ip: null,
  scope: "kernel_visible",
  availability: "unavailable",
};
const info = {
  status: { memoryUsagePercent: null, cpuUsagePercent: null, diskUsagePercent: null, bootTime: null, LoadAverage: null },
  version: { engineVersion: null, majorVersion: null, engineVersionTimestamp: null, majorVersionTimestamp: null, OSPlatform: "linux", OSVersion: null, goVersion: "go1.27.1", revision: null, modified: null },
  basic: { ip: null, systemName: "ADTR", companyName: null, officialWebsite: null },
  upgrade: { upgradeEngineVersion: null, upgradeMajorVersion: null },
  systemCurrentTime: when,
  current: { instance: "local-api", availability: "unavailable", stale: false, reason: "no_samples", availableSince: null, checkedAt: when, snapshot: null },
  capabilities: { engine: "not_configured" },
};

afterEach(() => vi.unstubAllGlobals());

it.each([
  ["hostname omitted by collector", null, null, true],
  ["preserves hostname exactly", " host-例 ", null, true],
  ["preserves literal replacement character", "\uFFFD", null, true],
  ["255 Unicode scalars (not JS code units)", "🚀".repeat(255), null, true],
  ["empty hostname", "", null, false],
  ["256 Unicode scalars", "🚀".repeat(256), null, false],
  ["C0 hostname control", "bad\u0000name", null, false],
  ["C1 hostname control", "bad\u0085name", null, false],
  ["unpaired surrogate", "bad\ud800", null, false],
  ["fabricated IP", "synthetic", "192.0.2.10", false],
  ["empty IP is not unavailable", null, "", false],
  ["missing IP is not explicit null", null, undefined, false],
] as const)("nodes: %s", async (_label, hostName, ip, ok) => {
  const payload = { nodeList: [{ ...node, hostName, ip }] };
  const fetcher = vi.fn(async () => Response.json(payload));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const read = systemAPI.nodes(signal);
  if (ok) await expect(read).resolves.toEqual(payload);
  else await expect(read).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith("/api/system/nodes", expect.objectContaining({ method: "GET", signal }));
});

it.each([
  ["available", true],
  ["unavailable", true],
  ["warming_up", false],
  ["unsupported", false],
  [null, false],
  [undefined, false],
] as const)("nodes availability: %s", async (availability, accepted) => {
  const value = { nodeList: [{ ...node, availability }] };
  vi.stubGlobal("fetch", async () => Response.json(value));
  const result = systemAPI.nodes(new AbortController().signal);
  if (accepted) await expect(result).resolves.toEqual(value);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
});

it.each([[null, true], ["192.0.2.10", false], ["", false], [undefined, false]] as const)(
  "info requires explicit unavailable IP: %j",
  async (ip, ok) => {
    const payload = { ...info, basic: { ...info.basic, ip } };
    const signal = new AbortController().signal;
    const fetcher = vi.fn(async () => Response.json(payload));
    vi.stubGlobal("fetch", fetcher);
    const read = systemAPI.info(signal);
    if (ok) await expect(read).resolves.toEqual(payload);
    else await expect(read).rejects.toMatchObject({ code: "invalid_response" });
    expect(fetcher).toHaveBeenCalledWith("/api/system/info", expect.objectContaining({ method: "GET", signal }));
  },
);

it.each([["info", 401, "unauthenticated"], ["nodes", 403, "forbidden"]] as const)(
  "leaves opaque denial from %s intact",
  async (kind, status, code) => {
    vi.stubGlobal("fetch", async () => new Response("<html>denied</html>", { status }));
    await expect(systemAPI[kind](new AbortController().signal))
      .rejects.toMatchObject({ status, code });
  },
);
