import { afterEach, describe, expect, it, vi } from "vitest";
import { systemAPI, systemReadError, systemError } from "./system-api";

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

describe("system read recovery guidance", () => {
  it.each([
    [401, "登录已失效，请重新登录。"],
    [403, "当前账户没有此系统健康操作权限，或权限已被撤销。"],
  ] as const)("describes the HTTP %s denial even with an unrelated JSON code", async (status, expected) => {
    vi.stubGlobal("fetch", async () =>
      Response.json({ error: "invalid_response" }, { status }),
    );
    const error = await systemAPI.health(signal()).catch((value) => value);
    expect(error).toMatchObject({ code: "invalid_response", status });
    expect(systemReadError(error)).toBe(expected);
    expect(systemError(error)).toBe("服务器结果无法确认。修改阈值前请重新读取服务器版本。");
  });

  it("keeps the password-change direction instead of a generic denial", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({ error: "password_change_required" }, { status: 403 }),
    );
    const error = await systemAPI.health(signal()).catch((value) => value);
    expect(systemReadError(error)).toBe("请先修改密码，再继续使用。");
  });
});
