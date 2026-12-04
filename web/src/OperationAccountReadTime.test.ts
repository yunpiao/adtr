import { afterEach, expect, it, vi } from "vitest";
import { operationAccountAPI } from "./operation-account-api";

const account = {
  accountId: "account-a",
  domainId: "domain-a",
  domain: "example.test",
  label: "Operator",
  revision: "2",
  credentialRevision: "1",
  credentialConfigured: true,
  storageState: "saved",
  verificationState: "unverified",
};
const midnight = "2024-02-29T00:00:00Z";
const cases: Array<[string, string, string, boolean]> = [
  ["leap day", midnight, "2024-02-29T23:59:59.999999999Z", true],
  ["equivalent fractions", midnight, "2024-02-29T00:00:00.000000000Z", true],
  ["sub-millisecond forward", midnight, "2024-02-29T00:00:00.000001Z", true],
  ["sub-millisecond reversal", "2024-02-29T00:00:00.000001Z", midnight, false],
  ["invalid creation date", "1900-02-29T00:00:00Z", midnight, false],
  ["invalid update date", midnight, "2024-04-31T00:00:00Z", false],
  ["rolled-over midnight", midnight, "2024-02-29T24:00:00Z", false],
  ["extra fraction digit", midnight, "2024-02-29T00:00:00.0000000001Z", false],
  ["not the UTC serialization", midnight, "2024-02-29T01:00:00+01:00", false],
];
afterEach(() => vi.unstubAllGlobals());

for (const view of ["list", "detail"] as const) {
  it.each(cases)(
    `${view} binds timestamps to valid UTC instants: %s`,
    async (_label, createdAt, updatedAt, accepts) => {
      const row = { ...account, createdAt, updatedAt };
      const body =
        view === "list"
          ? {
              page: { pageIdx: 1, pageSize: 20, total: 1, totalPage: 1 },
              List: [row],
              exhausted: true,
            }
          : { account: row };
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          Response.json(body, { headers: { "X-ADTR-User-ID": "3" } }),
        ),
      );
      const signal = new AbortController().signal;
      const request =
        view === "list"
          ? operationAccountAPI.list("", signal, 3)
          : operationAccountAPI.detail("account-a", signal, 3);
      if (accepts) {
        const data = await request;
        expect("List" in data ? data.List[0] : data).toEqual(row);
      } else {
        await expect(request).rejects.toMatchObject({ code: "invalid_response" });
      }
    },
  );
}
