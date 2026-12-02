import { afterEach, describe, expect, it, vi } from "vitest";
import { resourceRequest } from "./resource-api";

describe("resource GET status when the error envelope is missing", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [401, "<html>login</html>", "unauthenticated"],
    [401, "{}", "unauthenticated"],
    [401, '{"error":" "}', "unauthenticated"],
    [403, "", "forbidden"],
    [403, "null", "forbidden"],
    [403, '{"error":"password_change_required"}', "password_change_required"],
    [403, '{"error":"tenant_expired"}', "tenant_expired"],
    [409, '{"error":"tenant_not_configured"}', "tenant_not_configured"],
    [502, "<html>gateway</html>", "invalid_response"],
    [200, "<html>unexpected</html>", "invalid_response"],
  ] as const)(
    "preserves transport meaning for HTTP %i and %s",
    async (status, raw, code) => {
      const signal = new AbortController().signal;
      const fetch = vi.fn().mockResolvedValue(new Response(raw, { status }));
      vi.stubGlobal("fetch", fetch);
      await expect(resourceRequest("/tenant", signal)).rejects.toMatchObject({
        code,
        status,
      });
      expect(fetch).toHaveBeenCalledWith(
        "/api/resources/tenant",
        expect.objectContaining({ method: "GET", signal }),
      );
    },
  );

  it.each([
    ["<html>login</html>", "invalid_response"],
    ["{}", "internal"],
    ['{"error":"unauthenticated"}', "unauthenticated"],
  ] as const)("leaves mutation errors unchanged for %s", async (raw, code) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(raw, { status: 401 })),
    );
    await expect(
      resourceRequest("/tenant/save", new AbortController().signal, {}),
    ).rejects.toMatchObject({ code, status: 401 });
  });
});
