import { afterEach, expect, it, vi } from "vitest";
import { auditAPI } from "./audit-api";
const s = "2026-12-07T00:00:00";
const one = s + ".000000001Z", two = s + ".000000002Z";
const base = { loginUser: null, sourceIp: null, event: "event", eventArgs: "{}", eventResult: "NONE",
  logType: 9, logTypeName: "系统设置", userId: null, source: "auth", domainId: null,
  availability: { loginUser: false, sourceIp: false, path: false, requestId: false, eventResult: false },
  deleted: false, deletable: false, visibilityVersion: 0 };
afterEach(() => vi.unstubAllGlobals());
async function read(query: string, times: readonly string[], status = 200) {
  const body = { page: { pageIdx: 1, pageSize: 20, total: times.length, totalPage: times.length ? 1 : 0 },
    List: times.map((CreateTm, i) => ({ ...base, CreateTm, ID: "auth." + (times.length - i) })), exhausted: true };
  const fetcher = vi.fn(async () => Response.json(status === 200 ? body : { error: "invalid_input" }, { status }));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  try {
    return await auditAPI.list(query, signal);
  } finally {
    expect(fetcher).toHaveBeenCalledWith("/api/audit?" + query, expect.objectContaining({ method: "GET", signal }));
  }
}
it.each([
  ["default descending", "", [two, one], true],
  ["default wrong", "", [one, two], false],
  ["explicit descending", "createSort=-1", [two, one], true],
  ["explicit ascending", "createSort=1", [one, two], true],
  ["ascending wrong", "createSort=1", [two, one], false],
  ["equal instants use descending source ID", "", [s + ".1Z", s + ".100Z"], true],
  ["new second and fraction", "", ["2026-12-07T00:00:01Z", s + ".999999999Z"], true],
  ["encoded ascending", "createS%6frt=%31", [one, two], true],
  ["duplicate sort", "createSort=1&createSort=1", [], false],
  ["noncanonical sort", "createSort=01", [], false],
  ["unsupported sort", "createSort=0", [], false],
  ["empty valid page", "createSort=1", [], true],
] as const)("%s", async (_label, query, times, allowed) => {
  const result = read(query, times);
  if (allowed) expect((await result).List.map(row => row.CreateTm)).toEqual(times);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
});
it("preserves HTTP response for invalid sort", async () => {
  await expect(read("createSort=0", [], 400)).rejects.toMatchObject({status: 400});
});
