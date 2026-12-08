import { afterEach, expect, it, vi } from "vitest";
import { operationAccountAPI } from "./operation-account-api";

const root = "/api/operation-accounts/domains?";
const rows = [{ domainId: "parent-1", domain: "sales.example", revision: "1" }];
const result = (domains = rows) => ({
  domains, page: { pageIdx: 1, pageSize: 20, total: domains.length, totalPage: domains.length },
  exhausted: true,
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["filterKeyword=sales", rows, true],
  ["filter%4Beyword=les.ex", rows, true],
  ["filterKeyword=", rows, true],
  ["filterKeyword=Sales", rows, true],
  ["filterKeyword=missing", rows, false],
  ["filterKeyword=%25", rows, false],
  ["filterKeyword=_", rows, false],
  ["filterKeyword=missing", [], true],
  ["filterKeyword=x&filterKeyword=x", [], false],
  ["filterDomain=sales.example", [], false],
  ["?filterKeyword=sales", [], false],
  ["filterKeyword=%ZZ", [], false],
  ["filterKeyword=%FF", [], false],
  ["filterKeyword=x;y", [], false],
  ["filterKeyword=x%3By", [], true],
  ["filterKeyword=%00", [], false],
  ["filterKeyword=" + "a".repeat(51), [], false],
  ["filterKeyword=" + encodeURIComponent("中".repeat(50)), [], true],
] as const)("%s binds the successful response to the domain picker filter", async (query, reply, accepted) => {
  const value = result([...reply]), signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(value));
  vi.stubGlobal("fetch", fetcher);
  if (accepted) await expect(operationAccountAPI.domains(query, signal)).resolves.toEqual(value);
  else await expect(operationAccountAPI.domains(query, signal)).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledWith(root + query, expect.objectContaining({ method: "GET", signal }));
});

it("preserves server errors for invalid keywords and access denial", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ error: "invalid_input" }, { status: 400 }))
    .mockResolvedValueOnce(new Response("denied", { status: 403 }));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  await expect(operationAccountAPI.domains("filterKeyword=%ZZ", signal))
    .rejects.toMatchObject({ code: "invalid_input", status: 400 });
  await expect(operationAccountAPI.domains("filterKeyword=%ZZ", signal))
    .rejects.toMatchObject({ code: "forbidden", status: 403 });
});
