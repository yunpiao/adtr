import { afterEach, describe, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const signal = () => new AbortController().signal;
const denied = [
  [401, "unauthenticated"],
  [403, "forbidden"],
] as const;

afterEach(() => vi.unstubAllGlobals());

describe("system read denial status", () => {
  for (const [status, code] of denied) {
    it.each([
      "",
      "<html>gateway</html>",
      "null",
      "{}",
      '{"error":12}',
      '{"error":" "}',
    ])(`keeps ${status} with an unusable body %j`, async (body) => {
      const fetcher = vi.fn(async () => new Response(body, { status }));
      vi.stubGlobal("fetch", fetcher);
      const requestSignal = signal();

      await expect(
        systemAPI.services("port", requestSignal),
      ).rejects.toMatchObject({ code, status });
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(fetcher).toHaveBeenCalledWith(
        "/api/system/services?type=port",
        expect.objectContaining({ method: "GET", signal: requestSignal }),
      );
    });
  }

  it("retains a valid password-change code", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({ error: "password_change_required" }, { status: 403 }),
    );
    await expect(systemAPI.health(signal())).rejects.toMatchObject({
      code: "password_change_required",
      status: 403,
    });
  });
});
