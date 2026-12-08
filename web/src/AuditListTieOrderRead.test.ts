import { afterEach, expect, it, vi } from "vitest";
import { auditAPI } from "./audit-api";

const base = {
  loginUser: null, sourceIp: null, domainId: null, userId: null,
  event: "synthetic.operation", eventArgs: "{}", eventResult: "NONE",
  logType: 9, logTypeName: "系统设置", deleted: false, deletable: false,
  visibilityVersion: 0,
  availability: { loginUser: false, sourceIp: false, path: false, requestId: false, eventResult: false },
};
const ts = "2026-12-08T00:00:00";
const idTime = (ID: string, fraction = "") => ({
  ...base, ID, source: ID.split(".")[0], CreateTm: ts + fraction + "Z",
});
type Row = ReturnType<typeof idTime>;
afterEach(() => vi.unstubAllGlobals());

async function read(query: string, rows: readonly Row[], status = 200) {
  const fetcher = vi.fn(async () => Response.json(status === 200 ? {
    page: { pageIdx: 1, pageSize: 20, total: rows.length, totalPage: Number(rows.length > 0) },
    List: rows, exhausted: true,
  } : { error: "forbidden" }, { status }));
  const signal = new AbortController().signal;
  vi.stubGlobal("fetch", fetcher);
  try {
    return await auditAPI.list(query, signal);
  } finally {
    expect(fetcher).toHaveBeenCalledWith("/api/audit?" + query, expect.objectContaining({ method: "GET", signal }));
  }
}

const a2 = idTime("auth.2"), a10 = idTime("auth.10"), b1 = idTime("task.1");
const high = idTime("auth.9223372036854775807"), next = idTime("auth.9223372036854775806");
it.each([
  ["ascending source before ID", "createSort=1", [a10, b1], true],
  ["descending source before ID", "", [b1, a10], true],
  ["reject descending source in ascending", "createSort=1", [b1, a10], false],
  ["reject ascending source in descending", "", [a10, b1], false],
  ["numeric not lexical ascending", "createSort=1", [a2, a10], true],
  ["numeric not lexical descending", "createSort=-1", [a10, a2], true],
  ["lexical ascending fails", "createSort=1", [a10, a2], false],
  ["lexical descending fails", "", [a2, a10], false],
  ["bigint before safe conversion", "createSort=1", [next, high], true],
  ["reject reversed bigints", "createSort=1", [high, next], false],
  ["equivalent fractional instants use IDs", "", [idTime("auth.2", ".100"), idTime("auth.10", ".1")], false],
  ["zero fractional and whole second tie", "", [idTime("auth.10", ".000"), a2], true],
  ["primary time wins over source", "createSort=1", [b1, idTime("auth.1", ".000000001")], true],
  ["empty page", "", [], true],
] as const)("%s", async (_label, query, rows, allowed) => {
  const result = read(query, rows);
  if (allowed) expect((await result).List).toEqual(rows);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
});
it.each([401, 403, 404, 503])("keeps HTTP %s before tie validation", async status => {
  await expect(read("", [a2, a10], status)).rejects.toMatchObject({ status });
});
