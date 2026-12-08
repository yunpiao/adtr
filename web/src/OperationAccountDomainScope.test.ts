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

it.each([
  ["filterDomain=a.invalid", ["a.invalid", "ab.invalid"]],
  ["filterDomain=a.invalid", ["child.a.invalid"]],
  ["filterDomain=a.invalid&filterDomain=b.invalid", ["aa.invalid"]],
  ["filterDomain=x.invalid", ["x.invalid.co"]],
] as const)("rejects returned domains outside %s", async (query, domains) => {
  const fetcher = vi.fn().mockResolvedValue(asResponse(reply(domains.map((d, i) => account(d, i + 1)))));
  vi.stubGlobal("fetch", fetcher);
  await expect(read(query)).rejects.toMatchObject({ code: "invalid_response" });
});

it.each([
  ["", ["other.invalid"], 1],
  ["filterDomain=A.INVALID%2E&filter%44omain=b.invalid&filterDomain=a.invalid", ["b.invalid", "a.invalid"], 2],
  ["filterDomain=a.invalid", ["a.invalid", "a.invalid"], 1],
  ["filterDomain=a.invalid", [], 2],
  ["filterKeyword=%25_", ["abc.invalid"], 1],
  ["filterDomain=001.2.3.4&filterDomain=a.invalid", ["a.invalid"], 1],
] as const)("preserves authorized rows, order, and count drift for %s", async (query, domains, total) => {
  const value = reply(domains.map((d, i) => account(d, i + 1)), total);
  const signal = new AbortController().signal;
  const fetcher = vi.fn().mockResolvedValue(asResponse(value));
  vi.stubGlobal("fetch", fetcher);
  await expect(read(query, signal, 1)).resolves.toEqual(value);
  expect(fetcher).toHaveBeenCalledWith(`${base}?${query}`, {
    method: "GET", credentials: "same-origin", cache: "no-store", headers: {}, signal,
  });
});

it("keeps actor and HTTP errors higher priority than domain validation", async () => {
  const fetcher = vi.fn();
  fetcher.mockResolvedValueOnce(asResponse(reply([account("other.invalid")]), "2"));
  fetcher.mockResolvedValueOnce(new Response("not JSON", { status: 403 }));
  vi.stubGlobal("fetch", fetcher);
  await expect(read("filterDomain=a.invalid", undefined, 1)).rejects.toMatchObject({
    code: "domain_source_identity_changed", status: 401,
  });
  await expect(read("filterDomain=a.invalid")).rejects.toMatchObject({
    code: "forbidden", status: 403,
  });
});
