import { afterEach, expect, it, vi } from "vitest";
import { systemAPI, type StorageView } from "./system-api";

const now = "2026-11-29T00:00:00Z";
const view = (page: number, pageSize: number): StorageView => ({
  instance: "local-api",
  storage: [],
  total: 0,
  page,
  pageSize,
  availability: "unavailable",
  reason: "not_sampled",
  stale: false,
  observedAt: null,
  checkedAt: now,
});

afterEach(() => vi.unstubAllGlobals());

const cases = [
  [2, 10, 1, 10, false],
  [2, 10, 2, 20, false],
  [2, 10, 1, 20, false],
  [1, 10, 1, 10, true],
  [1, 20, 1, 20, true],
  [1, 30, 1, 30, true],
  [1, 40, 1, 40, true],
  [1, 50, 1, 50, true],
  [100000, 50, 100000, 50, true],
  [100000, 50, 99999, 50, false],
] as const;

it.each(cases)(
  "binds requested storage page %i/%i to returned %i/%i (%s)",
  async (page, pageSize, returnedPage, returnedSize, accept) => {
    const payload = view(returnedPage, returnedSize);
    const signal = new AbortController().signal;
    const fetcher = vi.fn(async () => Response.json(payload));
    vi.stubGlobal("fetch", fetcher);
    const result = systemAPI.storage(page, pageSize, signal);
    if (accept) await expect(result).resolves.toEqual(payload);
    else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(
      `/api/system/storage?instance=local-api&page=${page}&pageSize=${pageSize}`,
      expect.objectContaining({ method: "GET", signal }),
    );
  },
);

it.each([
  [401, "unauthenticated"],
  [403, "forbidden"],
  [503, "unavailable"],
] as const)("preserves storage HTTP %i", async (status, code) => {
  vi.stubGlobal("fetch", async () => Response.json({ error: code }, { status }));
  await expect(
    systemAPI.storage(2, 10, new AbortController().signal),
  ).rejects.toMatchObject({ code, status });
});
