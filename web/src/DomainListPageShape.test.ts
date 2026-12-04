import { afterEach, expect, it, vi } from "vitest";
import { domainAPI, type Connection } from "./domain-api";

const signal = new AbortController().signal;
function row(id: string): Connection {
  return {
    domainId: id,
    domain: `${id}.invalid`,
    dcHostName: "dc.fixture.invalid",
    ldapAddr: "192.0.2.1",
    port: "389",
    mode: "starttls",
    revision: "3",
    credentialRevision: "2",
    credentialConfigured: true,
    createdAt: "2026-11-09T00:00:00Z",
    updatedAt: "2026-11-09T00:00:00Z",
    connectionState: "unverified",
    lastDiagnostic: null,
    latestTaskUUID: "",
  };
}
const a = row("domain-a");
const b = row("domain-b");
function page(
  pageIdx: number,
  pageSize: number,
  total: number,
  rows: Connection[],
  exhausted: boolean,
  totalPage = Math.ceil(total / (pageSize === -1 ? 1000 : pageSize)),
) {
  return {
    page: { pageIdx, pageSize, total, totalPage },
    List: rows,
    exhausted,
  };
}
const cases: Array<[string, ReturnType<typeof page>, boolean]> = [
  ["normal page", page(1, 1, 2, [a], false), true],
  ["short page after count", page(1, 2, 3, [a], false), true],
  ["more rows after count", page(1, 2, 1, [b, a], true), true],
  ["empty changed page", page(1, 2, 3, [], false), true],
  ["empty beyond last page", page(4, 2, 3, [], true), true],
  ["no rows and no count", page(1, 2, 0, [], true), true],
  ["bounded all", page(1, -1, 2, [b, a], true), true],
  ["rows exceed LIMIT", page(1, 1, 2, [a, b], true), false],
  ["wrong totalPage", page(1, 2, 3, [a], false, 3), false],
  ["early exhausted", page(2, 2, 4, [a], true), false],
  ["late exhausted", page(2, 2, 3, [a], false), false],
  ["repeated row ID", page(1, 2, 2, [a, a], true), false],
  ["repeated ID in bounded all", page(1, -1, 2, [a, a], true), false],
];

afterEach(() => vi.unstubAllGlobals());

it.each(cases)("validates domain list result: %s", async (_name, body, ok) => {
  const query = `pageIdx=${body.page.pageIdx}&pageSize=${body.page.pageSize}`;
  const fetcher = vi.fn(async () => Response.json(body));
  vi.stubGlobal("fetch", fetcher);
  const result = domainAPI.list(query, signal);
  if (ok) await expect(result).resolves.toEqual(body);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    `/api/domains?${query}`,
    expect.objectContaining({ method: "GET", signal }),
  );
});

it("preserves a real denial before validating success metadata", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ error: "forbidden" }, { status: 403 })),
  );
  await expect(domainAPI.list("", signal)).rejects.toMatchObject({
    code: "forbidden",
    status: 403,
  });
});
