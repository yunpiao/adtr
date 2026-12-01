import { afterEach, expect, it, vi } from "vitest";
import { systemAPI, type StorageView } from "./system-api";

const now = "2026-12-01T12:00:00Z";
const row = (id: string) => ({
  id,
  mount: "/" + id,
  fs: "",
  totalBytes: null,
  usedBytes: null,
  freeBytes: null,
  reservedBytes: null,
  percent: null,
  availability: "unavailable" as const,
  reason: "no_samples",
  observedAt: now,
  source: "statfs",
  scope: "runtime_filesystem",
  alarmPercent: 85,
  revision: 0,
  alarmExceeded: null,
});
const view = (page: number, total: number, count: number): StorageView => ({
  instance: "local-api",
  page,
  pageSize: 10,
  total,
  storage: Array.from({ length: count }, (_, i) => row("mount-" + i)),
  availability: "unavailable",
  reason: "no_samples",
  stale: false,
  observedAt: null,
  checkedAt: now,
});

afterEach(() => vi.unstubAllGlobals());

it.each([
  [1, 0, 0],
  [1, 12, 10],
  [2, 12, 2],
  [3, 12, 0],
  [4, 32, 2],
  [100000, 32, 0],
])("preserves storage page %i with %i targets and %i rows", async (page, total, count) => {
  const payload = view(page, total, count);
  vi.stubGlobal("fetch", async () => Response.json(payload));
  await expect(
    systemAPI.storage(page, 10, new AbortController().signal),
  ).resolves.toEqual(payload);
});

it.each([
  [1, 12, 0],
  [1, 12, 11],
  [2, 12, 3],
  [3, 12, 1],
  [1, 0, 1],
])("rejects storage page %i with %i targets and %i inconsistent rows", async (page, total, count) => {
  vi.stubGlobal("fetch", async () => Response.json(view(page, total, count)));
  await expect(
    systemAPI.storage(page, 10, new AbortController().signal),
  ).rejects.toMatchObject({ code: "invalid_response" });
});

it("rejects repeated storage target IDs even when row count matches", async () => {
  const payload = view(2, 12, 2);
  payload.storage[1] = { ...payload.storage[1], id: payload.storage[0].id };
  vi.stubGlobal("fetch", async () => Response.json(payload));
  await expect(
    systemAPI.storage(2, 10, new AbortController().signal),
  ).rejects.toMatchObject({ code: "invalid_response" });
});
