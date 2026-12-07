import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const second = "2026-12-07T00:00:00";
const at = second + ".000000002Z";
const meta = { observedAt: at, availability: "available", source: "proc_stat", scope: "kernel_visible" };
const snapshot = { instance: "local-api", observedAt: at,
  memory: { ...meta, totalBytes: "2", usedBytes: "1", availableBytes: "1", percent: 50 },
  load: { ...meta, values: { one: 0, five: 0, fifteen: 0 } },
  uptime: { ...meta, seconds: 1 }, storage: [],
};
afterEach(() => vi.unstubAllGlobals());
it.each([
  ["optional interval omitted", "available", undefined, true],
  ["strictly previous nanosecond", "available", second + ".000000001Z", true],
  ["earlier epoch in another offset", "available", "2026-12-07T00:59:59.99+01:00", true],
  ["first observation", "warming_up", undefined, true],
  ["equal instant", "available", at, false],
  ["equal instant with different offset", "available", "2026-12-07T01:00:00.000000002+01:00", false],
  ["future nanosecond", "available", second + ".000000003Z", false],
  ["rollover date", "available", "2026-11-31T00:00:00Z", false],
  ["interval on unavailable", "unavailable", second + "Z", false],
  ["explicit null is not omitted", "available", null, false],
] as const)("%s", async (_label, availability, intervalStart, allowed) => {
  const data = { instance: "local-api", availability: "unavailable", stale: true, checkedAt: at, availableSince: at,
    snapshot: { ...snapshot, cpu: { ...meta, availability, ...(intervalStart === undefined ? {} : { intervalStart }), percent: availability === "available" ? 10 : null } },
  };
  const fetcher = vi.fn(async () => Response.json(data));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const result = systemAPI.current(signal);
  if (allowed) await expect(result).resolves.toEqual(data);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledWith("/api/system/resources/current?instance=local-api", expect.objectContaining({ method: "GET", signal }));
});
