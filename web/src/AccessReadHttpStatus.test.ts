import { afterEach, describe, expect, it, vi } from "vitest";
import { accessRequest, readAccessRoleList } from "./access-api";

afterEach(() => vi.unstubAllGlobals());

describe("access GET denial without an API envelope", () => {
  it.each([
    [401, "<html>sign in</html>", "unauthenticated"],
    [401, "{}", "unauthenticated"],
    [401, '{"error":"  "}', "unauthenticated"],
    [403, "", "forbidden"],
    [403, "null", "forbidden"],
    [403, '{"error":"password_change_required"}', "password_change_required"],
    [404, '{"error":"not_found"}', "not_found"],
    [502, "<html>gateway</html>", "invalid_response"],
    [200, "<html>unexpected</html>", "invalid_response"],
  ] as const)("preserves status %i and respects explicit API errors", async (status, body, code) => {
    const fetcher = vi.fn(async () => new Response(body, { status }));
    vi.stubGlobal("fetch", fetcher);
    const { signal } = new AbortController();
    await expect(readAccessRoleList("pageIdx=1", signal)).rejects.toMatchObject({ code, status });
    expect(fetcher).toHaveBeenCalledWith(
      "/api/access/roles?pageIdx=1",
      expect.objectContaining({ method: "GET", signal, cache: "no-store" }),
    );
  });

  it.each([
    ["<html>sign in</html>", "invalid_response"],
    ["{}", "internal"],
    ['{"error":"unauthenticated"}', "unauthenticated"],
  ] as const)("does not alter a POST error response", async (body, code) => {
    const fetcher = vi.fn(async () => new Response(body, { status: 401 }));
    vi.stubGlobal("fetch", fetcher);
    const { signal } = new AbortController();
    await expect(accessRequest("/check", signal, {}, "synthetic-csrf")).rejects.toMatchObject({ code, status: 401 });
    expect(fetcher).toHaveBeenCalledWith(
      "/api/access/check",
      expect.objectContaining({ method: "POST", signal }),
    );
  });

  it("preserves the original abort while reading a denied GET body", async () => {
    const ctrl = new AbortController();
    const reason = new DOMException("source aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn(async () => ({
      status: 401,
      ok: false,
      json: async () => { ctrl.abort(reason); throw reason; },
    })));
    await expect(accessRequest("/menu", ctrl.signal)).rejects.toBe(reason);
  });
});
