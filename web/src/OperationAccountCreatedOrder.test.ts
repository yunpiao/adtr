import { afterEach, expect, it, vi } from "vitest";
import { operationAccountAPI, type OperationAccount } from "./operation-account-api";

const base = "/api/operation-accounts";
const account = (domain: string, number = 1): OperationAccount => ({
  accountId: `account-${number}`,
  domainId: domain.replaceAll(".", "-"),
  domain,
  label: "Synthetic registration",
  revision: "2",
  credentialRevision: "1",
  credentialConfigured: true,
  createdAt: "2026-10-07T00:00:00Z",
  updatedAt: "2026-10-07T00:00:00Z",
  storageState: "saved",
  verificationState: "unverified",
});
const reply = (List: OperationAccount[], total = List.length) => ({
  page: { pageIdx: 1, pageSize: 20, total, totalPage: Math.ceil(total / 20) },
  List,
  exhausted: List.length >= total,
});
const read = (query: string, signal = new AbortController().signal, actor?: number) =>
  operationAccountAPI.list(query, signal, actor);
const asResponse = (value: unknown, actor = "1") =>
  new Response(JSON.stringify(value), { headers: { "X-ADTR-User-ID": actor } });

afterEach(() => vi.unstubAllGlobals());

const a = { ...account("a.invalid", 1), createdAt: "2026-10-07T00:00:00.100000001Z", updatedAt: "2026-10-07T00:00:01Z" };
const b = { ...account("a.invalid", 2), createdAt: "2026-10-07T00:00:00.1Z", updatedAt: "2026-10-07T00:00:02Z" };
const c = { ...account("a.invalid", 3), createdAt: "2026-10-07T00:00:00.100000000Z", updatedAt: "2026-10-07T00:00:03Z" };

it.each([
  ["newest first, count older than rows", [a, b, c], 1, true],
  ["equal time leaves database order alone", [a, c, b], 5, true],
  ["sort uses creation, not update time", [a, c], 2, true],
  ["later row is newer by one nanosecond", [b, a], 2, false],
  ["three rows with one pair out of order", [b, c, a], 3, false],
  ["empty page with count drift", [], 4, true],
] as const)("%s", async (_label, rows, total, valid) => {
  const value = reply([...rows], total);
  const signal = new AbortController().signal;
  const query = "filterDomain=A.INVALID.";
  const fetcher = vi.fn().mockResolvedValue(asResponse(value));
  vi.stubGlobal("fetch", fetcher);
  const result = read(query, signal, 1);
  if (valid) await expect(result).resolves.toEqual(value);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(`${base}?${query}`, {
    method: "GET", credentials: "same-origin", cache: "no-store", headers: {}, signal,
  });
});

it("retains actor and access errors before list validation", async () => {
  const fetcher = vi.fn();
  fetcher.mockResolvedValueOnce(asResponse(reply([b, a]), "2"));
  fetcher.mockResolvedValueOnce(new Response("read denied", { status: 403 }));
  vi.stubGlobal("fetch", fetcher);
  await expect(read("", undefined, 1)).rejects.toMatchObject({
    code: "domain_source_identity_changed", status: 401,
  });
  await expect(read("")).rejects.toMatchObject({ code: "forbidden", status: 403 });
});
