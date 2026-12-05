import { afterEach, expect, it, vi } from "vitest";
import { operationAccountAPI, type OperationAccount } from "./operation-account-api";

const row = (i: number): OperationAccount => ({
  accountId: `account-${i}`,
  domainId: `domain-${i}`,
  domain: `domain-${i}.invalid`,
  label: "Synthetic",
  revision: "1",
  credentialRevision: "1",
  credentialConfigured: true,
  createdAt: "2026-10-07T00:00:00Z",
  updatedAt: "2026-10-07T00:00:00Z",
  storageState: "saved",
  verificationState: "unverified",
});

afterEach(() => vi.unstubAllGlobals());

for (const kind of ["list", "domains"] as const) {
  it.each([
    ["fewer rows after count", 1, 20, 21, 2, 1, false, true],
    ["deleted rows on counted last page", 2, 20, 21, 2, 0, false, true],
    ["more rows after count", 1, 20, 1, 1, 3, true, true],
    ["rows past the counted total", 2, 20, 20, 1, 2, true, true],
    ["bounded all with rows after an empty count", 1, -1, 0, 0, 2, true, true],
    ["bounded all with fewer rows", 1, -1, 2, 1, 1, false, true],
    ["wrong exhausted flag", 2, 20, 21, 2, 0, true, false],
    ["wrong total-page count", 1, 20, 21, 1, 1, false, false],
    ["more rows than LIMIT", 1, 2, 1, 1, 3, true, false],
    ["bounded all rejects count beyond maximum", 1, -1, 1001, 2, 1, false, false],
    ["bounded all rejects rows beyond maximum", 1, -1, 1000, 1, 1001, true, false],
    ["unchanged exact first page", 1, 20, 1, 1, 1, true, true],
  ] as const)(`${kind}: %s`, async (_case, pageIdx, pageSize, total, totalPage, n, exhausted, ok) => {
    const rows = Array.from({ length: n }, (_, i) => row(i));
    const body = {
      page: { pageIdx, pageSize, total, totalPage },
      exhausted,
      ...(kind === "list" ? { List: rows } : {
        domains: rows.map(({ domainId, domain, revision }) => ({ domainId, domain, revision })),
      }),
    };
    const signal = new AbortController().signal;
    const query = `pageIdx=${pageIdx}&pageSize=${pageSize}`;
    const path = kind === "domains" ? "/domains" : "";
    const fetcher = vi.fn(async () => Response.json(body, { headers: { "X-ADTR-User-ID": "3" } }));
    vi.stubGlobal("fetch", fetcher);
    const read = kind === "list" ? operationAccountAPI.list(query, signal, 3) : operationAccountAPI.domains(query, signal);
    if (ok) await expect(read).resolves.toEqual(body);
    else await expect(read).rejects.toMatchObject({ code: "invalid_response" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(`/api/operation-accounts${path}?${query}`, expect.objectContaining({ method: "GET", signal }));
  });
}
