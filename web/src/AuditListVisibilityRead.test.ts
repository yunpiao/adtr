import { afterEach, expect, it, vi } from "vitest";
import { auditAPI } from "./audit-api";

const base = {
  loginUser: null, sourceIp: null, event: "login", eventArgs: "{}",
  eventResult: "NONE", CreateTm: "2026-12-07T00:00:00.000000001Z",
  logType: 9, logTypeName: "系统设置", userId: null, source: "auth",
  domainId: null, deletable: false, visibilityVersion: 0,
  availability: { loginUser: false, sourceIp: false, path: false, requestId: false, eventResult: false },
};

afterEach(() => vi.unstubAllGlobals());

async function read(query: string, flags: readonly boolean[], status = 200) {
  const body = {
    page: { pageIdx: 1, pageSize: 20, total: flags.length, totalPage: flags.length ? 1 : 0 },
    List: flags.map((deleted, i) => ({ ...base, deleted, visibilityVersion: deleted ? 1 : 0, ID: "auth." + (flags.length - i) })),
    exhausted: true,
  };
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
  ["default visible", "", [false], true],
  ["default rejects hidden", "", [true], false],
  ["visible rejects a mixed list", "visibility=visible", [false, true], false],
  ["hidden permits hidden", "visibility=hidden", [true], true],
  ["hidden rejects visible", "visibility=hidden", [false], false],
  ["all permits mixed rows", "visibility=all", [true, false], true],
  ["hidden permits an empty page", "visibility=hidden", [], true],
  ["decoded key and value", "visibilit%79=%68idden", [true], true],
  ["duplicate filter", "visibility=all&visibilit%79=all", [], false],
  ["empty filter", "visibility=", [], false],
  ["missing filter value", "visibility", [], false],
  ["unknown filter", "visibility=invalid", [], false],
] as const)("%s", async (_label, query, flags, allowed) => {
  const result = read(query, flags);
  if (allowed) expect((await result).List.map(row => row.deleted)).toEqual(flags);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
});

it.each([400, 401, 403, 503])("preserves HTTP %s before filter validation", async (status) => {
  await expect(read("visibility=invalid", [], status)).rejects.toMatchObject({ status });
});

it.each([
  ["never changed", false, 0, true],
  ["restored", false, 8, true],
  ["hidden", true, 8, true],
  ["hidden without a visibility row", true, 0, false],
] as const)("%s visibility projection", async (_label, deleted, visibilityVersion, valid) => {
  const body = {
    page: { pageIdx: 1, pageSize: 20, total: 1, totalPage: 1 },
    List: [{ ...base, ID: "auth.1", deleted, visibilityVersion }],
    exhausted: true,
  };
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(body));
  vi.stubGlobal("fetch", fetcher);
  const result = auditAPI.list("visibility=all", signal);
  if (valid) await expect(result).resolves.toEqual(body);
  else await expect(result).rejects.toMatchObject({code: "invalid_response"});
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith("/api/audit?visibility=all", expect.objectContaining({method: "GET", signal}));
});
