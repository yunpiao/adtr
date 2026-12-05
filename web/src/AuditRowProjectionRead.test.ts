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
const page = { pageIdx: 1, pageSize: 20, total: 1, totalPage: 1 };
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["UTC seconds", {}, true],
  ["exact signed max and nine fractional digits", { ID: "auth.9223372036854775807", CreateTm: "2024-02-29T12:30:00.123456789Z" }, true],
  ["positive IDs beyond JavaScript safe integers", { ID: "task.9007199254740993", source: "task" }, true],
  ["largest supported date", { CreateTm: "9999-12-31T23:59:59.999999999Z" }, true],
  ["overflow by one", { ID: "auth.9223372036854775808" }, false],
  ["nineteen digits above bigint range", { ID: "auth.9999999999999999999" }, false],
  ["zero ID", { ID: "auth.0" }, false],
  ["missing source binding", { ID: "task.1" }, false],
  ["non-leap day", { CreateTm: "2026-02-29T00:00:00Z" }, false],
  ["calendar rollover", { CreateTm: "2026-04-31T00:00:00Z" }, false],
  ["24:00 rolls into a different day", { CreateTm: "2026-10-07T24:00:00Z" }, false],
  ["offset not in UTC projection", { CreateTm: "2026-10-07T08:00:00+08:00" }, false],
  ["missing time zone", { CreateTm: "2026-10-07T00:00:00" }, false],
  ["too much fractional precision", { CreateTm: "2026-10-07T00:00:00.0123456789Z" }, false],
  ["only a date", { CreateTm: "2026-10-07" }, false],
] as const)("audit row projection: %s", async (_name, changes, ok) => {
  const value = { page, List: [{ ...row, ...changes }], exhausted: true };
  const fetcher = vi.fn(async () => Response.json(value));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const request = auditAPI.list("", signal);
  if (ok) await expect(request).resolves.toEqual(value);
  else await expect(request).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith("/api/audit?", expect.objectContaining({ method: "GET", signal }));
});

it("keeps HTTP denial ahead of row validation", async () => {
  vi.stubGlobal("fetch", async () => new Response("<html>denied</html>", { status: 403 }));
  await expect(auditAPI.list("", new AbortController().signal))
    .rejects.toMatchObject({ status: 403, code: "forbidden" });
});
