import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const at = "2026-12-07T00:00:00.000000009Z";
const meta = { observedAt: at, availability: "available", source: "proc_stat", scope: "kernel_visible" };
const storage = {
  ...meta, source: "statfs", scope: "runtime_filesystem", id: "runtime-root", mount: "/", fs: "",
  totalBytes: "10", usedBytes: "5", freeBytes: "5", reservedBytes: "0", percent: 50,
};
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["matching CPU", "cpu", at, true],
  ["matching memory with offset", "memory", "2026-12-07T01:00:00.000000009+01:00", true],
  ["matching storage with offset", "storage", "2026-12-06T23:00:00.000000009-01:00", true],
  ["CPU one nanosecond early", "cpu", "2026-12-07T00:00:00.000000008Z", false],
  ["memory one nanosecond late", "memory", "2026-12-07T00:00:00.00000001Z", false],
  ["storage different second", "storage", "2026-12-07T00:00:01.000000009Z", false],
  ["load not constrained by persistence", "load", "2026-12-07T00:00:01Z", true],
  ["uptime not constrained by persistence", "uptime", "2026-12-07T00:00:01Z", true],
] as const)("%s", async (_label, field, observedAt, accepted) => {
  const point = (key: typeof field) => field === key ? observedAt : at;
  const body = {
    instance: "local-api", availability: "unavailable", stale: true, checkedAt: at, availableSince: at,
    snapshot: {
      instance: "local-api", observedAt: at,
      cpu: { ...meta, observedAt: point("cpu"), percent: 20 },
      memory: { ...meta, observedAt: point("memory"), totalBytes: "2", usedBytes: "1", availableBytes: "1", percent: 50 },
      load: { ...meta, observedAt: point("load"), values: { one: 0, five: 0, fifteen: 0 } },
      uptime: { ...meta, observedAt: point("uptime"), seconds: 1 },
      storage: [{ ...storage, observedAt: point("storage") }],
    },
  };
  const fetcher = vi.fn(async () => Response.json(body));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const result = systemAPI.current(signal);
  if (accepted) await expect(result).resolves.toEqual(body);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledWith(
    "/api/system/resources/current?instance=local-api",
    expect.objectContaining({ method: "GET", signal }),
  );
});
