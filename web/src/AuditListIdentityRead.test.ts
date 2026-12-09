import { afterEach, expect, it, vi } from "vitest";
import { auditAPI, type AuditRow } from "./audit-api";

const at = "2026-12-07T00:00:00Z";
const later = "2026-12-07T00:00:01Z";
const row = (source: AuditRow["source"], id: string, CreateTm = at): AuditRow => ({
  ID: source + "." + id, source, CreateTm, loginUser: null,
  sourceIp: null, domainId: null, userId: null, event: "synthetic", eventArgs: "{}",
  eventResult: "NONE", logType: 9, logTypeName: "系统设置",
  availability: { loginUser: false, sourceIp: false, path: false, requestId: false, eventResult: false },
  deleted: false, deletable: false, visibilityVersion: 0,
});
afterEach(() => vi.unstubAllGlobals());
it.each([
  ["same source id and timestamp", "", [row("auth", "9"), row("auth", "9")], false],
  ["same source id at separate timestamps", "", [row("auth", "9", later), row("auth", "10"), row("auth", "9")], false],
  ["same source id with distinct projection", "createSort=1&visibility=all",
    [row("auth", "9"), { ...row("auth", "9", later), deleted: true, visibilityVersion: 4 }], false],
  ["same numeric id in different sources", "", [row("task", "9"), row("auth", "9")], true],
  ["same instant and different large ids", "createSort=1",
    [row("auth", "9223372036854775806"), row("auth", "9223372036854775807")], true],
  ["empty first page", "", [], true],
] as const)("%s", async (_label, query, List, valid) => {
  const body = { List, page: { pageIdx: 1, pageSize: 20, total: List.length, totalPage: Number(List.length > 0) }, exhausted: true };
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(body));
  vi.stubGlobal("fetch", fetcher);
  const result = auditAPI.list(query, signal);
  if (valid) await expect(result).resolves.toEqual(body);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith("/api/audit?" + query, expect.objectContaining({ method: "GET", signal }));
});
