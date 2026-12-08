import { afterEach, expect, it, vi } from "vitest";
import { operationAccountAPI, type OperationAccount } from "./operation-account-api";

const time = "2026-12-09T05:44:00Z";
const domain = (domainId: string, name: string) => ({ domainId, domain: name, revision: "1" });
const first = domain("domain-one", "one.invalid");
const second = domain("domain-two", "two.invalid");
const account = ({ domainId, domain }: typeof first, index: number): OperationAccount => ({
  accountId: `account-${index}`, domainId, domain, label: "Synthetic",
  revision: "1", credentialRevision: "1", credentialConfigured: true,
  createdAt: time, updatedAt: time, storageState: "saved", verificationState: "unverified",
});
const page = { pageIdx: 1, pageSize: 20, total: 3, totalPage: 1 };
const signal = () => new AbortController().signal;
const respond = (value: unknown) => {
  const fetcher = vi.fn(async () => Response.json(value, { headers: { "X-ADTR-User-ID": "1" } }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
};
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["distinct parents", [first, second], true],
  ["same parent can have multiple accounts", [first, first], true],
  ["same name under distinct IDs is inconsistent", [first, { ...second, domain: first.domain }], false],
  ["same ID under distinct names is inconsistent", [first, { ...second, domainId: first.domainId }], false],
] as const)("%s", async (_label, domains, accepted) => {
  const value = { page, List: domains.map(account), exhausted: false };
  const fetcher = respond(value), current = signal();
  const request = operationAccountAPI.list("", current, 1);
  if (accepted) await expect(request).resolves.toEqual(value);
  else await expect(request).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledWith("/api/operation-accounts?", expect.objectContaining({ method: "GET", signal: current }));
});

it.each([
  ["distinct live names", [first, second], true],
  ["duplicate canonical name", [first, { ...second, domain: first.domain }], false],
  ["duplicate live ID", [first, { ...second, domainId: first.domainId }], false],
  ["empty result while count changed", [], true],
] as const)("%s in parent picker", async (_label, domains, accepted) => {
  const value = { page, domains, exhausted: false };
  const fetcher = respond(value), current = signal();
  const request = operationAccountAPI.domains("", current);
  if (accepted) await expect(request).resolves.toEqual(value);
  else await expect(request).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledWith("/api/operation-accounts/domains?", expect.objectContaining({ method: "GET", signal: current }));
});
