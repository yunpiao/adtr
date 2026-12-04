import { afterEach, expect, it, vi } from "vitest";
import { operationAccountAPI } from "./operation-account-api";

const signal = new AbortController().signal;
const reads = [
  ["/api/operation-accounts?", () => operationAccountAPI.list("", signal)],
  [
    "/api/operation-accounts/domains?",
    () => operationAccountAPI.domains("", signal),
  ],
  [
    "/api/operation-accounts/detail?accountId=example",
    () => operationAccountAPI.detail("example", signal),
  ],
  [
    "/api/operation-accounts/mutation?idempotencyKey=fixture",
    () => operationAccountAPI.receipt("fixture", signal),
  ],
] as const;

afterEach(() => vi.unstubAllGlobals());

for (const [path, read] of reads) {
  it.each([
    ["HTML 401", 401, "<h1>Sign in</h1>", "unauthenticated"],
    ["empty 403", 403, "", "forbidden"],
    ["unstructured 404", 404, "{}", "not_found"],
    ["whitespace-only error", 403, '{"error":" "}', "forbidden"],
    [
      "structured 403",
      403,
      '{"error":"password_change_required"}',
      "password_change_required",
    ],
    ["malformed success", 200, "html", "invalid_response"],
    ["malformed 500", 500, "html", "invalid_response"],
  ] as const)("%s for " + path, async (_name, status, body, code) => {
    const fetcher = vi.fn(async () => new Response(body, { status }));
    vi.stubGlobal("fetch", fetcher);
    await expect(read()).rejects.toMatchObject({ code, status });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(
      path,
      expect.objectContaining({ method: "GET", signal, headers: {} }),
    );
  });
}

it("keeps a malformed POST response ambiguous rather than supplying a GET fallback", async () => {
  const fetcher = vi.fn(async () => new Response("html", { status: 403 }));
  vi.stubGlobal("fetch", fetcher);
  await expect(
    operationAccountAPI.delete(
      {
        accountId: "example",
        expectedRevision: "2",
        confirmAccountId: "example",
        idempotencyKey: "fixture",
      },
      { actorPassword: "", totpCode: "" },
      "synthetic-csrf",
      signal,
    ),
  ).rejects.toMatchObject({ code: "invalid_response", status: 403 });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/operation-accounts/delete",
    expect.objectContaining({
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": "synthetic-csrf",
      },
    }),
  );
});

it("preserves cancellation while consuming a denied GET body", async () => {
  const controller = new AbortController();
  const reason = new DOMException("cancelled", "AbortError");
  const body = new ReadableStream({
    start(stream) {
      controller.signal.addEventListener(
        "abort",
        () => stream.error(reason),
        { once: true },
      );
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(body, { status: 401 })),
  );
  const pending = operationAccountAPI.list("", controller.signal);
  await Promise.resolve();
  controller.abort(reason);
  await expect(pending).rejects.toBe(reason);
});
