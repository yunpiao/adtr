import { afterEach, describe, expect, it, vi } from "vitest";
import { systemAPI, type AlarmInput } from "./system-api";

const target: AlarmInput = {
  instance: "local-api", storageId: "runtime-root", setType: "alarm",
  percent: 89, expectedRevision: 4,
};
const proof = { actorPassword: "synthetic", totpCode: "000000" };
const csrf = "synthetic-csrf";
const updatedAt = "2026-12-05T13:00:00Z";
const receipt = (input: AlarmInput) => ({
  instance: input.instance, storageId: input.storageId,
  alarmPercent: input.percent, revision: input.expectedRevision + 1, updatedAt,
});

function deferred() {
  let finish!: (value: Response) => void;
  let fail!: (error: unknown) => void;
  const response = new Promise<Response>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  return { response, finish, fail };
}

afterEach(() => vi.unstubAllGlobals());

describe("storage alarm receipts bind to the sent request", () => {
  it("accepts both actual receipts when a shared input is reused and replies reverse", async () => {
    const a = deferred();
    const b = deferred();
    const dispatch = vi.fn()
      .mockImplementation(() => b.response)
      .mockResolvedValueOnce(a.response);
    vi.stubGlobal("fetch", dispatch);
    const signal = new AbortController().signal;
    const input = { ...target };
    const second = { ...target, storageId: "runtime-cache", percent: 90, expectedRevision: 14 };
    const first = systemAPI.settings(input, proof, csrf, signal);
    Object.assign(input, second);
    const later = systemAPI.settings(input, proof, csrf, signal);
    Object.assign(input, { storageId: "unrelated", percent: 85, expectedRevision: 40 });
    for (const sent of [target, second]) {
      expect(dispatch).toHaveBeenCalledWith(
        "/api/system/storage/settings",
        expect.objectContaining({
          method: "POST", signal, body: JSON.stringify({ ...sent, ...proof }),
          headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
        }),
      );
    }
    b.finish(Response.json({ result: 1, setting: receipt(second) }));
    a.finish(Response.json({ result: 1, setting: receipt(target) }));
    await expect(Promise.all([first, later])).resolves.toEqual([receipt(target), receipt(second)]);
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it("rejects a receipt that matches only the changed caller object", async () => {
    const response = deferred();
    const dispatch = vi.fn(() => response.response);
    vi.stubGlobal("fetch", dispatch);
    const input = { ...target };
    const pending = systemAPI.settings(input, proof, csrf, new AbortController().signal);
    Object.assign(input, { storageId: "runtime-cache", percent: 90, expectedRevision: 14 });
    response.finish(Response.json({ result: 1, setting: receipt(input) }));
    await expect(pending).rejects.toMatchObject({ code: "invalid_response" });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it.each([
    [403, "forbidden"],
    [409, "revision_conflict"],
  ] as const)("retains authoritative HTTP %i without retries", async (status, error) => {
    const dispatch = vi.fn(async () => Response.json({ error }, { status }));
    vi.stubGlobal("fetch", dispatch);
    const signal = new AbortController().signal;
    await expect(systemAPI.settings({ ...target }, proof, csrf, signal))
      .rejects.toMatchObject({ code: error, status });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("retains an abort unchanged without retrying the write", async () => {
    const response = deferred();
    const dispatch = vi.fn(() => response.response);
    vi.stubGlobal("fetch", dispatch);
    const controller = new AbortController();
    const pending = systemAPI.settings({ ...target }, proof, csrf, controller.signal);
    const abort = new DOMException("test abort", "AbortError");
    controller.abort(abort);
    response.fail(abort);
    await expect(pending).rejects.toBe(abort);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
});

describe("storage alarm receipt time follows the Go timestamp contract", () => {
  it.each([
    "2024-02-29T09:00:00.123456Z",
    "2026-12-05T13:00:00.123456789+09:00",
    "2026-12-05T13:00:00-03:30",
  ])("keeps the original valid timestamp %s", async (timestamp) => {
    const setting = { ...receipt(target), updatedAt: timestamp };
    const dispatch = vi.fn(async () => Response.json({ result: 1, setting }));
    vi.stubGlobal("fetch", dispatch);
    await expect(systemAPI.settings({ ...target }, proof, csrf, new AbortController().signal))
      .resolves.toEqual(setting);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it.each([
    "2026-02-29T00:00:00Z",
    "2026-04-31T00:00:00Z",
    "2026-12-05T24:00:00Z",
    "2026-12-05",
    "2026-12-05T13:00:00",
    "2026-12-05T13:00:00.1234567890Z",
    "2026-12-05T13:00:00Z\n",
    null,
  ])("rejects a malformed timestamp %s on success without a repeat POST", async (timestamp) => {
    const setting = { ...receipt(target), updatedAt: timestamp };
    const dispatch = vi.fn(async () => Response.json({ result: 1, setting }));
    vi.stubGlobal("fetch", dispatch);
    await expect(systemAPI.settings({ ...target }, proof, csrf, new AbortController().signal))
      .rejects.toMatchObject({ code: "invalid_response" });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
});
