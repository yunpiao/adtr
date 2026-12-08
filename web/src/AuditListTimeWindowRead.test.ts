import { afterEach, expect, it, vi } from "vitest";
import { auditAPI, type AuditRow } from "./audit-api";

const start = "2026-11-01T08:59:59.999999+09:00";
const end = "2026-10-31T23:00:00.000001Z";
const row = (CreateTm: string): AuditRow => ({
  ID: "auth.13", source: "auth", loginUser: null, sourceIp: null, domainId: null,
  userId: null, event: "login", eventArgs: "{}", eventResult: "SUCCESS",
  CreateTm, logType: 9, logTypeName: "系统设置", deleted: false, deletable: false,
  visibilityVersion: 0,
  availability: { loginUser: false, sourceIp: false, path: false, requestId: false, eventResult: true },
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["inclusive start", start, "2026-11-01T00:00:00.000001Z", "2026-10-31T23:59:59.999999Z", true],
  ["before start by a microsecond", start, undefined, "2026-10-31T23:59:59.999998Z", false],
  ["same rounded millisecond before end", undefined, "2026-11-01T00:00:00.000002Z", "2026-11-01T00:00:00.000001Z", true],
  ["exclusive end", undefined, end, end, false],
  ["at a zero-padded microsecond end", undefined, "2026-10-31T23:00:00.000001000Z", end, false],
  ["reversed known window", start, end, undefined, false],
  ["pass through a submicrosecond bound the DB rounds", "2026-10-31T23:59:59.999998999Z", undefined, "2026-10-31T23:59:59.999999Z", true],
] as const)("%s", async (_label, startTm, endTm, created, accepted) => {
  const params = new URLSearchParams();
  if (startTm) params.set("startTm", startTm);
  if (endTm) params.set("endTm", endTm);
  const List = created ? [row(created)] : [];
  const body = { List, page: { pageIdx: 1, pageSize: 20, total: List.length, totalPage: List.length }, exhausted: true };
  const fetcher = vi.fn(async () => Response.json(body));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  if (accepted) await expect(auditAPI.list(params.toString(), signal)).resolves.toEqual(body);
  else await expect(auditAPI.list(params.toString(), signal)).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledWith("/api/audit?" + params, expect.objectContaining({ method: "GET", signal }));
});
