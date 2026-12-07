import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const at = "2026-12-07T00:00:00Z";
const meta = { observedAt: at, availability: "available", source: "proc_meminfo", scope: "kernel_visible" } as const;
const memory = { ...meta, totalBytes: "9007199254740993", usedBytes: "9007199254740992", availableBytes: "1", percent: 100 };
function payload(load: Record<string, unknown>) {
  return {
    instance: "local-api", availability: "available", stale: false, availableSince: at, checkedAt: at,
    snapshot: { instance: "local-api", observedAt: at, memory,
      cpu: { ...meta, percent: 0 },
      uptime: { ...meta, seconds: 1 },
      load,
      storage: [],
    },
  };
}
const loadMeta = { ...meta, source: "proc_loadavg" };
const numbers = { one: 0, five: 0.125, fifteen: 4294967295 };
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["valid zero fractional and max values", { ...loadMeta, values: numbers }, true],
  ["values omitted on available", loadMeta, false],
  ["null on available", { ...loadMeta, values: null }, false],
  ["null on read failure", { ...loadMeta, availability: "unavailable", reason: "read_failed", values: null }, true],
  ["null on unsupported", { ...loadMeta, availability: "unsupported", values: null }, true],
  ["values on unavailable", { ...loadMeta, availability: "unavailable", values: numbers }, false],
  ["values on unsupported", { ...loadMeta, availability: "unsupported", values: numbers }, false],
  ["above Go bound", { ...loadMeta, values: { ...numbers, one: 4294967295.5 } }, false],
  ["negative", { ...loadMeta, values: { ...numbers, five: -0.125 } }, false],
  ["string", { ...loadMeta, values: { ...numbers, fifteen: "1" } }, false],
] as const)("%s", async (_label, load, passes) => {
  const data = payload(load);
  const fetcher = vi.fn(async () => Response.json(data));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const result = systemAPI.current(signal);
  if (passes) await expect(result).resolves.toEqual(data);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledWith("/api/system/resources/current?instance=local-api", expect.objectContaining({ method: "GET", signal }));
});

it("does not reject a preserved measurement merely because its containing snapshot is stale", async () => {
  const data = { ...payload({ ...loadMeta, values: numbers }), availability: "unavailable", reason: "stale", stale: true };
  vi.stubGlobal("fetch", async () => Response.json(data));
  await expect(systemAPI.current(new AbortController().signal)).resolves.toEqual(data);
});
