import { afterEach, expect, it, vi } from "vitest";
import { readResourceGrants } from "./resource-grants-read";

const scope = (resources: unknown[]) => ({
  authorizationScopeOnly: true,
  list: [{ application: "ad", resources }],
});

afterEach(() => vi.unstubAllGlobals());

function respond(value: unknown, status = 200) {
  const fetcher = vi.fn(async () => Response.json(value, { status }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

it("reads the exact GET and preserves valid IDs in server order", async () => {
  const complete = scope(["a.b-0_x", "0", "z".repeat(128)]);
  const fetcher = respond(complete);
  const { signal } = new AbortController();
  await expect(readResourceGrants(signal)).resolves.toEqual(complete);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/resources/grants",
    expect.objectContaining({ method: "GET", signal, cache: "no-store" }),
  );
});

it("accepts the server's canonical empty scope", async () => {
  const complete = { authorizationScopeOnly: true, list: [] };
  respond(complete);
  await expect(readResourceGrants(new AbortController().signal)).resolves.toEqual(complete);
});

for (const [label, value] of [
  ["null result", null],
  ["null row", { authorizationScopeOnly: true, list: [null] }],
  ["missing scope marker", { list: [] }],
  ["foreign application", { authorizationScopeOnly: true, list: [{ application: "other", resources: ["domain"] }] }],
  ["object ID in a mixed row", scope(["valid", { id: "invalid" }])],
  ["numeric ID", scope([123])],
  ["blank ID", scope([""])],
  ["trailing newline", scope(["domain\n"])],
  ["overlong ID", scope(["a".repeat(129)])],
  ["duplicate ID", scope(["duplicate", "duplicate"])],
  ["empty AD row", scope([])],
  ["multiple AD rows", { authorizationScopeOnly: true, list: [...scope(["a"]).list, ...scope(["b"]).list] }],
] as const) {
  it(`rejects the entire response for ${label}`, async () => {
    respond(value);
    await expect(readResourceGrants(new AbortController().signal)).rejects.toMatchObject({
      code: "invalid_response",
    });
  });
}

it("preserves a real and typed server denial", async () => {
  respond({ error: "tenant_expired" }, 403);
  await expect(readResourceGrants(new AbortController().signal)).rejects.toMatchObject({
    code: "tenant_expired",
    status: 403,
  });
});
