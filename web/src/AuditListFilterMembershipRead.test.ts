import { afterEach, expect, it, vi } from "vitest";
import { auditAPI } from "./audit-api";

type Key = readonly [event: string, logType: number];
const login = ["login", 9] as const;
const update = ["resource.update", 7] as const;
const base = {
  source: "auth", loginUser: null, sourceIp: null, domainId: null, userId: null,
  eventArgs: "{}", eventResult: "NONE", logTypeName: "未知", deleted: false,
  deletable: false, visibilityVersion: 0,
  availability: { loginUser: false, sourceIp: false, path: false, requestId: false, eventResult: false },
};
afterEach(() => vi.unstubAllGlobals());

async function read(query: string, keys: readonly Key[], status = 200) {
  const rows = keys.map(([event, logType], i) => ({
    ...base, ID: "auth." + (i + 1), event, logType,
    CreateTm: "2026-12-07T00:00:0" + (9 - i) + "Z",
  }));
  const fetcher = vi.fn(async () => Response.json(status === 200 ? {
    page: { pageIdx: 1, pageSize: 20, total: rows.length, totalPage: Number(rows.length > 0) },
    List: rows, exhausted: true,
  } : { error: "forbidden" }, { status }));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  try {
    return await auditAPI.list(query, signal);
  } finally {
    expect(fetcher).toHaveBeenCalledWith("/api/audit?" + query, expect.objectContaining({ method: "GET", signal }));
  }
}

it.each([
  ["no restriction without lists", "keyword=unrelated", [login, update], true],
  ["empty page remains valid", "filterEvent=login&logTypeList=9", [], true],
  ["match event only", "filterEvent=login", [login], true],
  ["exact event, not substring", "filterEvent=log", [login], false],
  ["case is not folded", "filterEvent=LOGIN", [login], false],
  ["match one of the event choices", "filterEvent=login&filterEvent=resource.update", [login, update], true],
  ["reject any out-of-filter event", "filterEvent=login", [login, update], false],
  ["match type only", "logTypeList=7", [update], true],
  ["reject any out-of-filter type", "logTypeList=7", [update, login], false],
  ["match one of the type choices", "logTypeList=7&logTypeList=9", [login, update], true],
  ["both restrictions apply", "filterEvent=login&logTypeList=9", [login], true],
  ["one matching field is not enough", "filterEvent=login&logTypeList=7", [login], false],
  ["matching type does not override event", "filterEvent=resource.update&logTypeList=9", [login], false],
  ["encoded keys and values", "filterEven%74=%6Cogin&logType%4Cist=%39", [login], true],
  ["same event may belong to different types", "filterEvent=login", [login, ["login", 8]], true],
  ["encoded delimiter is literal", "filterEvent=a%26b%3Bc", [["a&b;c", 9]], true],
  ["Unicode strings are not normalized", "filterEvent=%C3%A9", [["e\u0301", 9]], false],
] as const)("%s", async (_label, query, rows, allowed) => {
  const result = read(query, rows);
  if (allowed) expect((await result).List.map(row => [row.event, row.logType])).toEqual(rows);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
});

it.each([401, 403, 404, 503])("retains HTTP error %s before membership validation", async status => {
  await expect(read("filterEvent=resource.update&logTypeList=7", [login], status)).rejects.toMatchObject({ status });
});
