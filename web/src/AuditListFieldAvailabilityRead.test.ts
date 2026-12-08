import { afterEach, expect, it, vi } from "vitest";
import { auditAPI } from "./audit-api";

afterEach(() => vi.unstubAllGlobals());

const values = [null, "", "synthetic-value"] as const;
const cases = values.flatMap(loginUser =>
  values.flatMap(sourceIp => [false, true].flatMap(loginAvailable =>
    [false, true].map(ipAvailable => [loginUser, sourceIp, loginAvailable, ipAvailable] as const))));

async function read(loginUser: string | null, sourceIp: string | null, loginAvailable: boolean, ipAvailable: boolean, status = 200) {
  const row = {
    ID: "auth.1", source: "auth", loginUser, sourceIp, domainId: null,
    userId: null, CreateTm: "2026-12-08T00:00:00Z", event: "login",
    eventArgs: "{}", eventResult: "NONE", logType: 9, logTypeName: "系统设置",
    deleted: false, deletable: false, visibilityVersion: 0,
    availability: { loginUser: loginAvailable, sourceIp: ipAvailable, path: true, requestId: false, eventResult: false },
  };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(status === 200 ? {
    page: { pageIdx: 1, pageSize: 20, total: 1, totalPage: 1 },
    List: [row], exhausted: true,
  } : { error: "forbidden" }, { status })));
  return { result: auditAPI.list("", new AbortController().signal), row };
}

it.each(cases)("binds availability to the nullable fields, including empty text (%s)", async (loginUser, sourceIp, loginAvailable, ipAvailable) => {
  const { result, row } = await read(loginUser, sourceIp, loginAvailable, ipAvailable);
  if (loginAvailable === (loginUser !== null) && ipAvailable === (sourceIp !== null))
    expect((await result).List).toEqual([row]);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
});

it.each([401, 403, 503])("preserves HTTP %s before row validation", async status => {
  const { result } = await read(null, null, true, true, status);
  await expect(result).rejects.toMatchObject({ status });
});
