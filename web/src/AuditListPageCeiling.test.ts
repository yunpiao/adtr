import { afterEach, expect, it, vi } from "vitest";
import { auditAPI } from "./audit-api";

const time = "2026-10-07T00:00:00Z";
const row = {
  ID: "auth.1",
  loginUser: null,
  sourceIp: null,
  event: "login",
  eventArgs: "{}",
  eventResult: "SUCCESS",
  CreateTm: time,
  logType: 9,
  logTypeName: "系统设置",
  userId: null,
  source: "auth",
  domainId: null,
  availability: { loginUser: false, sourceIp: false, path: false, requestId: false, eventResult: true },
  deleted: false,
  deletable: true,
  visibilityVersion: 0,
};
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["within first page", 1, 20, 45, 20, true],
  ["past page limit", 1, 20, 45, 21, false],
  ["within final page", 3, 20, 45, 5, true],
  ["past remainder", 3, 20, 45, 6, false],
  ["beyond final page", 4, 20, 45, 0, true],
  ["unexpected row beyond final page", 4, 20, 45, 1, false],
  ["empty search", 1, 20, 0, 0, true],
  ["unexpected row for empty search", 1, 20, 0, 1, false],
  ["complete all mode", 1, -1, 1000, 1000, true],
  ["past all-mode budget", 1, -1, 1000, 1001, false],
  ["past all-mode count", 1, -1, 5, 6, false],
  ["large valid coordinates", 1000000, 100, 100000000, 100, true],
  ["rejects short first page", 1, 20, 45, 1, false],
  ["rejects missing interior page", 2, 20, 45, 0, false],
  ["rejects short final page", 3, 20, 45, 4, false],
  ["rejects short all-results page", 1, -1, 3, 2, false],
  ["rejects all-results count beyond 1000", 1, -1, 1001, 1001, false],
  ["empty all-results page", 1, -1, 0, 0, true],
] as const)("%s", async (_label, pageIdx, pageSize, total, count, accepted) => {
  const totalPage = Math.ceil(total / (pageSize === -1 ? 1001 : pageSize));
  const payload = {
    page: { pageIdx, pageSize, total, totalPage },
    List: Array.from({ length: count }, (_, index) => ({ ...row, ID: "auth." + (count - index) })),
    exhausted: pageIdx >= totalPage,
  };
  const query = new URLSearchParams({ pageIdx: String(pageIdx), pageSize: String(pageSize) }).toString();
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(payload));
  vi.stubGlobal("fetch", fetcher);
  const result = auditAPI.list(query, signal);
  if (accepted) await expect(result).resolves.toEqual(payload);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith("/api/audit?" + query, expect.objectContaining({ method: "GET", signal }));
});

it("retains the server all-mode limit response", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ error: "result_too_large" }, { status: 422 }));
  await expect(auditAPI.list("pageSize=-1", new AbortController().signal))
    .rejects.toMatchObject({ code: "result_too_large", status: 422 });
});
