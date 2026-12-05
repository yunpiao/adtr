import { afterEach, describe, expect, it, vi } from "vitest";
import { logAPI } from "./operational-log-api";

const earlier = "2026-12-05T13:00:02.120001Z";
const later = "2026-12-05T13:00:02.120002Z";
const last = "2026-12-05T13:00:15Z";
const row = (module: "api" | "worker", firstRecordedAt: string | null) => ({
  module,
  registered: true,
  firstRecordedAt,
  lastRecordedAt: firstRecordedAt === null ? null : last,
  recordedCount: firstRecordedAt === null ? 0 : 2,
});
const sources = (api: string | null, worker: string | null, firstRecordedAt: string | null) => ({
  modules: [row("api", api), row("worker", worker)],
  coverage: { mode: "best_effort", gapsPossible: true, journalCreatedAt: "2026-12-05T13:00:00Z", firstRecordedAt },
  reports: [],
  reportsTruncated: false,
});
function read(payload: unknown, status = 200, actor = "1") {
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(payload, {
    status,
    headers: { "X-ADTR-User-ID": actor },
  }));
  vi.stubGlobal("fetch", fetcher);
  const pending = logAPI.sources(signal, 1);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith("/api/system/logs/sources",
    expect.objectContaining({ method: "GET", signal }));
  return pending;
}
afterEach(() => vi.unstubAllGlobals());

describe("operational-log sources share a single coverage aggregate", () => {
  it.each([
    sources(null, null, null),
    sources(earlier, null, earlier),
    sources(null, later, later),
    sources(later, earlier, earlier),
    sources("2026-12-05T13:00:02.12Z", later, "2026-12-05T13:00:02.120000Z"),
  ])("keeps empty or consistent coverage and the original timestamps", async payload => {
    await expect(read(payload)).resolves.toEqual(payload);
  });

  it.each([
    sources(null, null, earlier),
    sources(earlier, null, null),
    sources(null, later, earlier),
    sources(later, earlier, later),
    sources(earlier, later, last),
  ])("rejects coverage that disagrees with the module rows", async payload => {
    await expect(read(payload)).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("preserves authority failures before checking coverage", async () => {
    const inconsistent = sources(earlier, null, null);
    await expect(read(inconsistent, 200, "2")).rejects.toMatchObject({
      code: "unauthenticated", status: 401,
    });
    await expect(read({ error: "forbidden" }, 403)).rejects.toMatchObject({
      code: "forbidden", status: 403,
    });
  });
});
