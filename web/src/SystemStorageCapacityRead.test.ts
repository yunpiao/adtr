import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const at = "2026-12-06T00:00:00Z";
const meta = { observedAt: at, source: "statfs", scope: "runtime_filesystem", availability: "available" as const };
const disk = () => ({
  ...meta, id: "runtime-root", mount: "/", fs: "overlay",
  totalBytes: "9007199254740993", usedBytes: "1801439850948198",
  freeBytes: "7205759403792794", reservedBytes: "1",
  percent: (Number(1801439850948198n) / Number(9007199254740992n)) * 100,
});
const storage = (row: Record<string, unknown>, stale = false) => ({
  instance: "local-api", page: 1, pageSize: 20, total: 1, checkedAt: at,
  observedAt: at, availability: stale ? "unavailable" : "available", stale,
  storage: [{
    ...row, alarmPercent: 85, revision: 0,
    alarmExceeded: stale || row.availability !== "available" ? null : Number(row.percent) >= 85,
  }],
});
const current = (row: Record<string, unknown>) => ({
  instance: "local-api", availability: "available", stale: false,
  availableSince: at, checkedAt: at,
  snapshot: {
    instance: "local-api", observedAt: at, cpu: { ...meta, percent: 20 },
    memory: { ...meta, percent: 20, usedBytes: "1", availableBytes: "4", totalBytes: "5" },
    uptime: { ...meta, seconds: 5 },
    load: { ...meta, values: { one: 1, five: 2, fifteen: 3 } },
    storage: [row],
  },
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  { totalBytes: "9007199254740992" },
  { usedBytes: null },
  { freeBytes: null },
  { reservedBytes: null },
  { totalBytes: "18446744073709551616", usedBytes: "18446744073709551616", freeBytes: "0", reservedBytes: "0", percent: 100 },
  { totalBytes: "100", usedBytes: "0", freeBytes: "0", reservedBytes: "100", percent: 0 },
  { percent: 20 },
  { totalBytes: "100", usedBytes: "40", freeBytes: "40", reservedBytes: "20", percent: 40 },
])("rejects inconsistent available capacity %j in both reads", async (patch) => {
  const row = { ...disk(), ...patch };
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json(storage(row)))
    .mockResolvedValueOnce(Response.json(current(row)));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  await expect(systemAPI.storage(1, 20, signal)).rejects.toMatchObject({ code: "invalid_response" });
  await expect(systemAPI.current(signal)).rejects.toMatchObject({ code: "invalid_response" });
});

it.each([
  [disk(), false],
  [{ ...disk(), totalBytes: "18446744073709551615", usedBytes: "18446744073709551615", freeBytes: "0", reservedBytes: "0", percent: 100 }, false],
  [{ ...disk(), totalBytes: "100", usedBytes: "40", freeBytes: "40", reservedBytes: "20", percent: 50 }, false],
  [disk(), true],
  [{ ...disk(), totalBytes: null, usedBytes: null, freeBytes: null, reservedBytes: null, percent: null, availability: "unavailable" }, false],
] as const)("preserves exact decimals, threshold, no-data and stale context", async (row, stale) => {
  const value = storage(row, stale);
  const fetcher = vi.fn().mockResolvedValue(Response.json(value));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  await expect(systemAPI.storage(1, 20, signal)).resolves.toEqual(value);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/system/storage?instance=local-api&page=1&pageSize=20",
    expect.objectContaining({ method: "GET", signal }),
  );
});

it("keeps a read denial instead of reporting a capacity error", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Denied", { status: 403 })));
  await expect(systemAPI.storage(1, 20, new AbortController().signal)).rejects.toMatchObject({
    code: "forbidden", status: 403,
  });
});
