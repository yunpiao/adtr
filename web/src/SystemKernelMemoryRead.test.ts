import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const at = "2026-12-07T00:00:00Z";
const meta = { observedAt: at, availability: "available", source: "proc_meminfo", scope: "kernel_visible" } as const;
const memory = { ...meta, totalBytes: "9007199254740993", usedBytes: "9007199254740992", availableBytes: "1", percent: 100 };
function payload(m: Record<string, unknown>) {
  return {
    instance: "local-api", availability: "available", stale: false, availableSince: at, checkedAt: at,
    snapshot: { instance: "local-api", observedAt: at, memory: m,
      cpu: { ...meta, percent: 0 },
      uptime: { ...meta, seconds: 1 },
      load: { ...meta, availability: "unavailable", values: null },
      storage: [],
    },
  };
}
afterEach(() => vi.unstubAllGlobals());
it.each([
  ["large values above safe integer", memory, true],
  ["genuine zero", { ...memory, usedBytes: "0", availableBytes: memory.totalBytes, percent: 0 }, true],
  ["ordinary usage", { ...memory, totalBytes: "20", usedBytes: "5", availableBytes: "15", percent: 25 }, true],
  ["unavailable leaves all values null", { ...memory, percent: null, availability: "unavailable", reason: "invalid_data", totalBytes: null, usedBytes: null, availableBytes: null }, true],
  ["unsupported can still carry metadata", { ...memory, percent: null, availability: "unsupported", totalBytes: null, usedBytes: null, availableBytes: null }, true],
  ["unavailable cannot report a total", { ...memory, percent: null, availability: "unavailable", usedBytes: null, availableBytes: null }, false],
  ["unavailable cannot report used bytes", { ...memory, percent: null, availability: "unavailable", totalBytes: null, availableBytes: null }, false],
  ["unsupported cannot report available bytes", { ...memory, percent: null, availability: "unsupported", totalBytes: null, usedBytes: null }, false],
  ["unavailable includes explicit null fields", { ...memory, percent: null, availability: "unavailable", totalBytes: null, usedBytes: null, availableBytes: undefined }, false],
  ["one byte discrepancy", { ...memory, availableBytes: "0" }, false],
  ["missing total", { ...memory, totalBytes: null }, false],
  ["missing used", { ...memory, usedBytes: null }, false],
  ["missing available", { ...memory, availableBytes: null }, false],
  ["zero denominator", { ...memory, totalBytes: "0", usedBytes: "0", availableBytes: "0", percent: 0 }, false],
  ["beyond uint64", { ...memory, totalBytes: "18446744073709551616", usedBytes: "0", availableBytes: "18446744073709551616", percent: 0 }, false],
  ["wrong percentage", { ...memory, totalBytes: "20", usedBytes: "5", availableBytes: "15", percent: 24 }, false],
] as const)("%s", async (_label, m, accepted) => {
  const value = payload(m);
  const fetcher = vi.fn(async () => Response.json(value));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const read = systemAPI.current(signal);
  if (accepted) await expect(read).resolves.toEqual(value);
  else await expect(read).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledWith(
    "/api/system/resources/current?instance=local-api",
    expect.objectContaining({ method: "GET", signal }),
  );
});
