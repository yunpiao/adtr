import { afterEach, expect, it, vi } from "vitest";
import { auditAPI } from "./audit-api";
import { emptyHistoryQuery, type ExportHistoryQuery } from "./audit-history";

const id = "00000000-0000-4000-8000-000000000001";
const actor = 42;
const at = "2026-12-03T00:00:00.000002Z";
const windowStart = "2026-12-03T00:00:00.000001Z";
const windowEnd = "2026-12-03T00:00:00.000003Z";
const row = {
  taskUUID: id,
  fileName: `audit-${id}.xlsx`,
  modelType: "Audit",
  fileType: "xlsx",
  state: "queued",
  progress: 0,
  error: "",
  createdAt: at,
  updatedAt: at,
  attempt: 0,
  maxAttempts: 5,
  downloadReady: false,
  downloadStatus: "not_ready",
};
const page = (pageIdx = 1, pageSize = 1, list = [row]) => ({
  page: { pageIdx, pageSize, total: list.length, totalPage: list.length },
  list,
  exhausted: true,
});
const query = (): ExportHistoryQuery => ({
  ...emptyHistoryQuery(),
  pageSize: 1,
  status: ["queued"],
  startTm: windowStart,
  endTm: windowEnd,
});
function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => { resolve = done; });
  return { promise, resolve };
}
const response = (value: unknown, userID = actor, status = 200) =>
  Response.json(value, { status, headers: { "X-ADTR-User-ID": String(userID) } });

afterEach(() => vi.unstubAllGlobals());

it("uses independent wire filters for overlapping history reads", async () => {
  const first = deferred();
  const second = deferred();
  const fetcher = vi.fn()
    .mockResolvedValueOnce(first.promise)
    .mockResolvedValueOnce(second.promise);
  vi.stubGlobal("fetch", fetcher);
  const input = query();
  const signal1 = new AbortController().signal;
  const signal2 = new AbortController().signal;
  const slow = auditAPI.history(input, signal1, actor);
  input.status[0] = "running";
  input.pageSize = 2;
  input.startTm = at;
  input.sortTm = 1;
  const fast = auditAPI.history(input, signal2, actor);
  input.pageIdx = 2;
  input.endTm = at;
  input.status.length = 0;

  const url1 = new URL(fetcher.mock.calls[0][0], "https://example.test");
  const url2 = new URL(fetcher.mock.calls[1][0], "https://example.test");
  expect(url1.pathname).toBe("/api/audit/exports/history");
  expect(url2.pathname).toBe(url1.pathname);
  expect([...url1.searchParams.entries()]).toEqual([
    ["pageIdx", "1"], ["pageSize", "1"], ["sortTm", "-1"], ["status", "queued"],
    ["startTm", windowStart], ["endTm", windowEnd],
  ]);
  expect([...url2.searchParams.entries()]).toEqual([
    ["pageIdx", "1"], ["pageSize", "2"], ["sortTm", "1"], ["status", "running"],
    ["startTm", at], ["endTm", windowEnd],
  ]);
  expect(fetcher.mock.calls[0][1]).toMatchObject({ method: "GET", signal: signal1 });
  expect(fetcher.mock.calls[1][1]).toMatchObject({ method: "GET", signal: signal2 });
  const fastPage = page(1, 2, [{ ...row, state: "running" }]);
  second.resolve(response(fastPage));
  // Settle the slow response even if a regression rejects the fast one.
  const settledFast = fast.then((value) => value, (error) => error);
  const settledSlow = slow.then((value) => value, (error) => error);
  const gotFast = await settledFast;
  first.resolve(response(page()));
  const gotSlow = await settledSlow;
  expect(gotFast).toEqual(fastPage);
  expect(gotSlow).toEqual(page());
});

it("rejects a row matched only by later status and inclusive-start mutations", async () => {
  const pending = deferred();
  vi.stubGlobal("fetch", vi.fn(() => pending.promise));
  const input = query();
  input.startTm = at;
  const result = auditAPI.history(input, new AbortController().signal, actor);
  input.status[0] = "running";
  input.startTm = windowStart;
  pending.resolve(response(page(1, 1, [{ ...row, state: "running", createdAt: windowStart }])));
  await expect(result).rejects.toMatchObject({ code: "invalid_response" });
});

it("retains actor mismatch and HTTP denial before projection", async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(response({}, actor + 1))
    .mockResolvedValueOnce(response({ error: "forbidden" }, actor + 1, 403));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  await expect(auditAPI.history(query(), signal, actor))
    .rejects.toMatchObject({ code: "unauthenticated", status: 401 });
  await expect(auditAPI.history(query(), signal, actor))
    .rejects.toMatchObject({ code: "forbidden", status: 403 });
});

it("rejects an invalid filter before fetching", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  await expect(auditAPI.history({ ...query(), pageSize: 0 }, new AbortController().signal, actor))
    .rejects.toMatchObject({ code: "invalid_input" });
  expect(fetcher).toHaveBeenCalledTimes(0);
});
